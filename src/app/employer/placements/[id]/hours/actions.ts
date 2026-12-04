"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireEmployer } from "@/lib/auth/session";
import { userMessage, type DbError } from "@/lib/errors";
import { formError, parseForm, type FormState } from "@/lib/forms";
import { isUuid } from "@/lib/listings/ids";
import { canQueryHours } from "@/lib/placements/filters";
import { HOURS_FIELD, parseShownHours, queryHoursSchema, sameHours } from "@/lib/placements/form";
import { placementLink } from "@/lib/placements/links";
import {
  HOURS_ALREADY_CONFIRMED,
  HOURS_CHANGED,
  HOURS_CONFIRMED,
  HOURS_QUERIED,
  HOURS_SOME_CHANGED,
  HOURS_SOME_FAILED,
} from "@/lib/placements/notices";
import { windowAround } from "@/lib/placements/words";
import { createClient } from "@/lib/supabase/server";

// Confirming the hours a student has logged, or asking the student to check them. Any
// member of the organisation may. The database does the confirming (review_hours), one day
// at a time; these actions check who is asking, that the placement is the organisation's
// and that each day belongs to that placement, and they only act on a day whose hours are
// still what the page showed.

const NOT_FOUND = "We could not find that placement.";
const NO_SUCH_HOURS = "We could not find those hours. Go back to the placement and try again.";
// The database's own words for a day that someone has confirmed in the meantime.
const ALREADY_CONFIRMED = "These hours are already confirmed.";
// The database's answer when the hours it holds are not the ones the page showed.
const HOURS_MOVED = "These hours have changed since you opened the page. Check them and try again.";

type Supabase = Awaited<ReturnType<typeof createClient>>;

// Sends the person back to the placement, at its hours. The pages the browser has kept are
// thrown away first: they show the hours as they were, and the browser's back button would
// otherwise bring them back with a "Confirm" button for hours that are already confirmed.
// The list of placements and the dashboard count hours that are waiting, too.
function backToHours(placementId: string, options: { notice: string; since?: number; until?: number }): never {
  revalidatePath("/", "layout");
  redirect(placementLink(placementId, { ...options, fragment: "hours" }));
}

// The placement, if it is this organisation's. The database would refuse someone else's
// hours too; asking first means the answer never says whether they exist.
async function ownPlacement(supabase: Supabase, organisationId: string, id: string) {
  return supabase.from("placements").select("id, status").eq("id", id).eq("employer_id", organisationId).maybeSingle();
}

// Confirms one day or several: the button beside a day sends that day, and "Confirm all"
// sends every day the page listed. Afterwards the page says exactly what was confirmed.
export async function confirmHours(_state: FormState, formData: FormData): Promise<FormState> {
  const { organisation } = await requireEmployer();
  const placementId = formData.get("placement_id");
  if (!isUuid(placementId)) return formError(NOT_FOUND);
  const shown = parseShownHours(formData.getAll(HOURS_FIELD));
  if (!shown) return formError(NO_SUCH_HOURS);

  const supabase = await createClient();
  const mine = await ownPlacement(supabase, organisation.id, placementId);
  if (mine.error) return formError(userMessage(mine.error));
  if (!mine.data) return formError(NOT_FOUND);

  // The days as they stand now, and only those logged against this placement.
  const stored = await supabase
    .from("hours_logs")
    .select("id, hours, status")
    .eq("placement_id", placementId)
    .in("id", shown.map((entry) => entry.id));
  if (stored.error) return formError(userMessage(stored.error));
  const days = new Map(stored.data.map((day) => [day.id, day]));

  const confirmed: string[] = [];
  let changed = 0;
  let alreadyConfirmed = 0;
  let failure: DbError | null = null;
  for (const entry of shown) {
    const day = days.get(entry.id);
    if (!day) continue;
    if (day.status === "confirmed") {
      alreadyConfirmed += 1;
      continue;
    }
    // The student has changed the hours since the page was opened. Confirming them now
    // would confirm a number the employer has not seen, and confirmed hours cannot be changed.
    if (!sameHours(entry.hours, day.hours)) {
      changed += 1;
      continue;
    }
    // The database confirms only the hours the page showed: if the student changes them in
    // between, it refuses, and the day is counted as changed.
    const { error } = await supabase.rpc("review_hours", {
      p_hours_log_id: entry.id,
      p_confirm: true,
      p_expected_hours: entry.hours,
    });
    if (!error) confirmed.push(entry.id);
    else if (error.code === "P0001" && error.message === ALREADY_CONFIRMED) alreadyConfirmed += 1;
    else if (error.code === "P0001" && error.message === HOURS_MOVED) changed += 1;
    else {
      // Stop at the first fault. What has been confirmed so far stays confirmed.
      failure = error;
      break;
    }
  }

  if (confirmed.length === 0) {
    if (failure) return formError(userMessage(failure));
    if (changed > 0) backToHours(placementId, { notice: HOURS_CHANGED });
    if (alreadyConfirmed > 0) backToHours(placementId, { notice: HOURS_ALREADY_CONFIRMED });
    return formError(NO_SUCH_HOURS);
  }
  if (failure) console.error("Could not confirm some hours", { code: failure.code, message: failure.message });

  // When the database recorded each confirmation, so that the page can read back exactly
  // these days and name them. If this cannot be read the page says less, and no more.
  const reviewed = await supabase.from("hours_logs").select("reviewed_at").eq("placement_id", placementId).in("id", confirmed);
  const window = reviewed.error ? null : windowAround(reviewed.data.map((day) => day.reviewed_at));
  backToHours(placementId, {
    notice: failure ? HOURS_SOME_FAILED : changed > 0 ? HOURS_SOME_CHANGED : HOURS_CONFIRMED,
    since: window?.since,
    until: window?.until,
  });
}

// Asks the student to check one day's hours, with a note they will read. The form is on
// its own page.
export async function queryHours(_state: FormState, formData: FormData): Promise<FormState> {
  const { organisation } = await requireEmployer();
  const placementId = formData.get("placement_id");
  if (!isUuid(placementId)) return formError(NOT_FOUND, formData);
  const shown = parseShownHours(formData.getAll(HOURS_FIELD));
  const entry = shown?.length === 1 ? shown[0] : undefined;
  if (!entry) return formError(NO_SUCH_HOURS, formData);
  const parsed = parseForm(queryHoursSchema, formData);
  if (parsed.state) return parsed.state;

  const supabase = await createClient();
  const mine = await ownPlacement(supabase, organisation.id, placementId);
  if (mine.error) return formError(userMessage(mine.error), formData);
  if (!mine.data) return formError(NOT_FOUND, formData);
  // The student can only send hours again while the placement is running, so asking them
  // to after it is over would be asking for something they cannot do.
  if (!canQueryHours(mine.data.status)) {
    return formError("Hours can only be queried while a placement is in progress or paused.", formData);
  }

  const stored = await supabase
    .from("hours_logs")
    .select("id, hours, status")
    .eq("placement_id", placementId)
    .eq("id", entry.id)
    .maybeSingle();
  if (stored.error) return formError(userMessage(stored.error), formData);
  if (!stored.data) return formError(NO_SUCH_HOURS, formData);
  if (stored.data.status === "confirmed") return formError(ALREADY_CONFIRMED, formData);
  // A second query would replace the note the student has already been sent.
  if (stored.data.status === "queried") {
    return formError("These hours have already been queried. Go back to the placement to see what was asked.", formData);
  }
  if (!sameHours(entry.hours, stored.data.hours)) {
    return formError("The student changed these hours after you opened this page. Go back to the placement and check them.", formData);
  }

  const { error } = await supabase.rpc("review_hours", {
    p_hours_log_id: entry.id,
    p_confirm: false,
    p_note: parsed.data.note,
    p_expected_hours: entry.hours,
  });
  if (error?.code === "P0001" && error.message === HOURS_MOVED) {
    return formError("The student changed these hours after you opened this page. Go back to the placement and check them.", formData);
  }
  if (error) return formError(userMessage(error), formData);

  backToHours(placementId, { notice: HOURS_QUERIED });
}
