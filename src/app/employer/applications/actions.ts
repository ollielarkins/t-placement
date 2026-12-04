"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { notSuccessfulSchema } from "@/lib/applications/form";
import { applicationLink } from "@/lib/applications/links";
import { statusChangeMessage } from "@/lib/applications/words";
import { requireEmployer } from "@/lib/auth/session";
import { userMessage } from "@/lib/errors";
import { formError, parseForm, type FormState } from "@/lib/forms";
import { isUuid } from "@/lib/listings/ids";
import { createClient } from "@/lib/supabase/server";

// What an employer can do with an application: shortlist it, make an offer, or say it was
// not successful (which is also how an offer is withdrawn). Any member of the organisation
// may. The database decides whether each move is allowed (set_application_status); these
// actions check who is asking and which application, and show its answer.

const NOT_FOUND = "We could not find that application.";

type Move = {
  status: "shortlisted" | "offered" | "rejected";
  reason?: string;
  // The message to show afterwards, which can depend on where the application stood.
  notice: (was: string) => string;
};

async function changeStatus(organisationId: string, formData: FormData, move: Move): Promise<FormState> {
  const id = formData.get("application_id");
  if (!isUuid(id)) return formError(NOT_FOUND, formData);

  const supabase = await createClient();
  // The application has to be for one of this organisation's listings. The database checks
  // that too; asking first gives the same "not found" whether or not the application exists.
  const mine = await supabase
    .from("applications")
    .select("id, status, listing:listings!inner(employer_id)")
    .eq("id", id)
    .eq("listing.employer_id", organisationId)
    .maybeSingle();
  if (mine.error) return formError(userMessage(mine.error), formData);
  if (!mine.data) return formError(NOT_FOUND, formData);

  const { error } = await supabase.rpc("set_application_status", {
    p_application_id: id,
    p_status: move.status,
    p_reason: move.reason,
  });
  if (error) return formError(statusChangeMessage(userMessage(error)), formData);

  // The pages the browser has kept show the application, its list and the dashboard's
  // numbers as they were. They are thrown away, so the back button shows them as they now are.
  revalidatePath("/", "layout");
  redirect(applicationLink(id, { notice: move.notice(mine.data.status) }));
}

export async function shortlistApplication(_state: FormState, formData: FormData): Promise<FormState> {
  const { organisation } = await requireEmployer();
  return changeStatus(organisation.id, formData, { status: "shortlisted", notice: () => "application-shortlisted" });
}

// The form for this is on its own page, which says what an offer sets in motion.
export async function makeOffer(_state: FormState, formData: FormData): Promise<FormState> {
  const { organisation } = await requireEmployer();
  return changeStatus(organisation.id, formData, { status: "offered", notice: () => "offer-made" });
}

// Final, and the student reads the reason. Marking an application that has an offer as not
// successful is how the offer is withdrawn.
export async function markNotSuccessful(_state: FormState, formData: FormData): Promise<FormState> {
  const { organisation } = await requireEmployer();
  const parsed = parseForm(notSuccessfulSchema, formData);
  if (parsed.state) return parsed.state;
  return changeStatus(organisation.id, formData, {
    status: "rejected",
    reason: parsed.data.reason,
    notice: (was) => (was === "offered" ? "offer-withdrawn" : "application-not-successful"),
  });
}
