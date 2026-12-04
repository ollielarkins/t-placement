"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireEmployer } from "@/lib/auth/session";
import { userMessage } from "@/lib/errors";
import { formError, parseForm, type FormState } from "@/lib/forms";
import { isUuid } from "@/lib/listings/ids";
import type { PlacementStatus } from "@/lib/placements/filters";
import { endEarlySchema, pauseSchema } from "@/lib/placements/form";
import { placementLink } from "@/lib/placements/links";
import { placementChangeMessage, statusNowMessage } from "@/lib/placements/words";
import { createClient } from "@/lib/supabase/server";

// What an employer can do to a placement once the student's college has approved it:
// confirm it has started, pause it, resume it, end it early or mark it as complete. Any
// member of the organisation may. The database decides whether each move is allowed
// (set_placement_status); these actions check who is asking and which placement, and show
// its answer.

const NOT_FOUND = "We could not find that placement.";

type Move = {
  status: "in_progress" | "paused" | "complete" | "ended_early";
  // The statuses the button for this move is shown in. The database has its own list of
  // allowed moves; this one is narrower, so that a button does what it said: "Confirm the
  // placement has started" must not resume a placement someone has since paused.
  from: readonly PlacementStatus[];
  reason?: string;
  // The message to show afterwards, which can depend on where the placement stood.
  notice: (was: PlacementStatus) => string;
};

async function changeStatus(organisationId: string, formData: FormData, move: Move): Promise<FormState> {
  const id = formData.get("placement_id");
  if (!isUuid(id)) return formError(NOT_FOUND, formData);

  const supabase = await createClient();
  // The placement has to be this organisation's. The database checks that too, but what it
  // says about someone else's placement gives away the status it is in. Asking first gives
  // the same "not found" whether or not the placement exists.
  const mine = await supabase
    .from("placements")
    .select("id, status")
    .eq("id", id)
    .eq("employer_id", organisationId)
    .maybeSingle();
  if (mine.error) return formError(userMessage(mine.error), formData);
  if (!mine.data) return formError(NOT_FOUND, formData);
  if (!move.from.includes(mine.data.status)) return formError(statusNowMessage(mine.data.status), formData);

  const { error } = await supabase.rpc("set_placement_status", {
    p_placement_id: id,
    p_status: move.status,
    p_reason: move.reason,
  });
  if (error) return formError(placementChangeMessage(userMessage(error)), formData);

  // The database tells everyone in the organisation about the change, the person who made
  // it included, so the count of unread notifications in the header is out of date.
  revalidatePath("/", "layout");
  redirect(placementLink(id, { notice: move.notice(mine.data.status) }));
}

// The college has approved the placement and the student has started.
export async function startPlacement(_state: FormState, formData: FormData): Promise<FormState> {
  const { organisation } = await requireEmployer();
  return changeStatus(organisation.id, formData, {
    status: "in_progress",
    from: ["approved"],
    notice: () => "placement-started",
  });
}

// The student and their college can read the reason. The form is on its own page.
export async function pausePlacement(_state: FormState, formData: FormData): Promise<FormState> {
  const { organisation } = await requireEmployer();
  const parsed = parseForm(pauseSchema, formData);
  if (parsed.state) return parsed.state;
  return changeStatus(organisation.id, formData, {
    status: "paused",
    from: ["in_progress"],
    reason: parsed.data.reason,
    notice: () => "placement-paused",
  });
}

export async function resumePlacement(_state: FormState, formData: FormData): Promise<FormState> {
  const { organisation } = await requireEmployer();
  return changeStatus(organisation.id, formData, {
    status: "in_progress",
    from: ["paused"],
    notice: () => "placement-resumed",
  });
}

// Final: a placement that has ended early cannot be restarted. A placement that was
// approved but never started is ended the same way. The form is on its own page.
export async function endPlacementEarly(_state: FormState, formData: FormData): Promise<FormState> {
  const { organisation } = await requireEmployer();
  const parsed = parseForm(endEarlySchema, formData);
  if (parsed.state) return parsed.state;
  return changeStatus(organisation.id, formData, {
    status: "ended_early",
    from: ["approved", "in_progress", "paused"],
    reason: parsed.data.reason,
    notice: (was) => (was === "approved" ? "placement-not-going-ahead" : "placement-ended"),
  });
}

// Final too. The database refuses until the confirmed hours reach the target, and its
// message says how far short they are. The form is on its own page.
export async function completePlacement(_state: FormState, formData: FormData): Promise<FormState> {
  const { organisation } = await requireEmployer();
  return changeStatus(organisation.id, formData, {
    status: "complete",
    from: ["in_progress"],
    notice: () => "placement-complete",
  });
}
