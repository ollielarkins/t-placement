"use server";

import type { Route } from "next";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { canDecide, DECISION_STATUS, STATUS_CHANGED, statusFrom, type Decision } from "@/lib/admin/decisions";
import { insuranceCheckSchema, reasonSchema, verifyConfirmSchema } from "@/lib/admin/forms";
import { employerHref, employerListingsHref, employerPeopleHref } from "@/lib/admin/links";
import { seenVersionsFrom, verifyEmployer } from "@/lib/admin/verify";
import { requireAdmin } from "@/lib/auth/session";
import { isUuid } from "@/lib/documents/files";
import { userMessage } from "@/lib/errors";
import { formError, parseForm, type FormState } from "@/lib/forms";
import { createClient, type ServerClient } from "@/lib/supabase/server";

// What T-Placement's admins do to an employer: check its documents, then verify, reject or
// suspend it, pause one of its listings or make it live again, and make one of its people an
// admin when it has none.
//
// Every action checks for itself that the person is an admin (anyone else gets the "you do
// not have access" page), and the database's own functions check again. Nothing here trusts
// the form beyond which employer or document it names.

// Shown when a form arrives without the hidden answers our pages put in it.
const OUT_OF_DATE = "This form is out of date. Go back to the employer's page and try again.";

// Where every decision and every document check ends. The pages the browser has kept show
// the queue, its counts and the employer as they were; they are thrown away first, so the
// back button shows them as they now are.
function changedGoTo(href: Route): never {
  revalidatePath("/", "layout");
  redirect(href);
}

// Refuses a decision that was made on an out-of-date page: another admin has changed the
// employer's status since, or the decision does not apply to the status it has now.
async function statusProblem(
  supabase: ServerClient,
  organisationId: string,
  seenStatus: FormDataEntryValue | null,
  decision: Decision,
): Promise<string | null> {
  const current = await supabase
    .from("organisations")
    .select("status")
    .eq("id", organisationId)
    .eq("type", "employer")
    .maybeSingle();
  if (current.error) return userMessage(current.error);
  if (!current.data) return "Organisation not found.";
  if (statusFrom(seenStatus) !== current.data.status || !canDecide(current.data.status, decision)) return STATUS_CHANGED;
  return null;
}

// Verify. The form carries the versions of the details the admin was shown, and the
// database refuses if the employer has changed anything since.
export async function verifyEmployerAction(_state: FormState, formData: FormData): Promise<FormState> {
  await requireAdmin();
  const organisationId = formData.get("organisation_id");
  const seen = seenVersionsFrom(formData);
  if (!isUuid(organisationId) || !seen) return formError(OUT_OF_DATE);

  const confirmed = parseForm(verifyConfirmSchema, formData);
  if (confirmed.state) return { message: confirmed.state.message, fieldErrors: confirmed.state.fieldErrors };

  const supabase = await createClient();
  const refusal =
    (await statusProblem(supabase, organisationId, formData.get("seen_status"), "verify")) ??
    refusalOf(await verifyEmployer(supabase, organisationId, seen));
  if (refusal) {
    // The page under the message is read again, so the admin sees the details as they are
    // now, and the tick box comes back empty.
    revalidatePath(employerHref(organisationId));
    return formError(refusal);
  }
  changedGoTo(employerHref(organisationId, "employer-verified"));
}

const refusalOf = (result: { ok: true } | { ok: false; message: string }) => (result.ok ? null : result.message);

export async function rejectEmployerAction(_state: FormState, formData: FormData): Promise<FormState> {
  return decideWithReason("reject", formData);
}

export async function suspendEmployerAction(_state: FormState, formData: FormData): Promise<FormState> {
  return decideWithReason("suspend", formData);
}

// Reject or suspend, with the reason the employer will read. Which of the two comes from
// the action that was called, not from the form. The database pauses the employer's live
// listings as part of the same change.
async function decideWithReason(decision: "reject" | "suspend", formData: FormData): Promise<FormState> {
  await requireAdmin();
  const organisationId = formData.get("organisation_id");
  if (!isUuid(organisationId)) return formError(OUT_OF_DATE);

  const parsed = parseForm(reasonSchema, formData);
  if (parsed.state) return parsed.state;

  const supabase = await createClient();
  const refusal = await statusProblem(supabase, organisationId, formData.get("seen_status"), decision);
  if (refusal) return formError(refusal, formData);

  const { error } = await supabase.rpc("admin_set_organisation_status", {
    p_organisation_id: organisationId,
    p_status: DECISION_STATUS[decision],
    p_note: parsed.data.reason,
  });
  if (error) return formError(userMessage(error), formData);

  changedGoTo(employerHref(organisationId, decision === "reject" ? "employer-rejected" : "employer-suspended"));
}

// Marks one document as checked. For insurance the admin confirms or corrects the date it
// runs out. This cannot be undone, so its form is on a page of its own.
export async function checkDocumentAction(_state: FormState, formData: FormData): Promise<FormState> {
  await requireAdmin();
  const documentId = formData.get("document_id");
  if (!isUuid(documentId)) return formError(OUT_OF_DATE);

  const supabase = await createClient();
  const found = await supabase.from("documents").select("organisation_id, kind").eq("id", documentId).maybeSingle();
  if (found.error) return formError(userMessage(found.error), formData);
  if (!found.data) return formError("Document not found.", formData);

  let expiresOn: string | undefined;
  if (found.data.kind === "insurance") {
    const parsed = parseForm(insuranceCheckSchema(), formData);
    if (parsed.state) return parsed.state;
    expiresOn = parsed.data.expires_on;
  }

  const { error } = await supabase.rpc("admin_check_document", { p_document_id: documentId, p_expires_on: expiresOn });
  if (error) return formError(userMessage(error), formData);

  changedGoTo(employerHref(found.data.organisation_id, "document-checked"));
}

// T-Placement pauses one of an employer's listings, or holds one the employer had paused.
// Either way only T-Placement can make it live again, and the employer's people are told.
export async function pauseListingAction(_state: FormState, formData: FormData): Promise<FormState> {
  return changeListing("paused", formData);
}

// T-Placement makes live again a listing it paused. The database checks that the listing
// could go live (the employer verified, its insurance checked and in date, the listing
// complete) and tells the employer's people.
export async function makeListingLiveAction(_state: FormState, formData: FormData): Promise<FormState> {
  return changeListing("live", formData);
}

async function changeListing(status: "paused" | "live", formData: FormData): Promise<FormState> {
  await requireAdmin();
  const organisationId = formData.get("organisation_id");
  const listingId = formData.get("listing_id");
  if (!isUuid(organisationId) || !isUuid(listingId)) return formError(OUT_OF_DATE);

  const supabase = await createClient();
  // The listing must be this employer's, so that the page the admin returns to is the one
  // the listing is on. A form that mixes two employers is refused.
  const found = await supabase
    .from("listings")
    .select("status, tplacement_pause:listing_pauses(paused_at)")
    .eq("id", listingId)
    .eq("employer_id", organisationId)
    .maybeSingle();
  if (found.error) return formError(userMessage(found.error));
  if (!found.data) return formError("Listing not found.");

  const notice = status === "paused" ? "listing-paused" : "listing-live";
  // Already as asked, by another admin or an earlier press of the button: nothing changes,
  // and that is not an error.
  const pausedByTplacement = found.data.status === "paused" && found.data.tplacement_pause !== null;
  if (status === "paused" ? pausedByTplacement : found.data.status === "live") {
    changedGoTo(employerListingsHref(organisationId, notice));
  }

  const { error } = await supabase.rpc("set_listing_status", { p_listing_id: listingId, p_status: status });
  if (error) return formError(userMessage(error));

  changedGoTo(employerListingsHref(organisationId, notice));
}

// T-Placement makes one of an organisation's people its admin. Offered when the organisation
// has no admin (its only admin's account was deleted), so that someone can run it again.
export async function makeAdminAction(_state: FormState, formData: FormData): Promise<FormState> {
  await requireAdmin();
  const organisationId = formData.get("organisation_id");
  const userId = formData.get("user_id");
  if (!isUuid(organisationId) || !isUuid(userId)) return formError(OUT_OF_DATE);

  const supabase = await createClient();
  const { error } = await supabase.rpc("set_membership_role", {
    p_organisation_id: organisationId,
    p_user_id: userId,
    p_role: "admin",
  });
  if (error) return formError(userMessage(error));

  changedGoTo(employerPeopleHref(organisationId, "member-made-admin"));
}
