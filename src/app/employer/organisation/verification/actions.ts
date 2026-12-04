"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireEmployer } from "@/lib/auth/session";
import { isUuid } from "@/lib/documents/files";
import { insuranceUploadSchema, safeguardingLeadSchema } from "@/lib/documents/forms";
import { DELETE_MESSAGES, deleteDocument, UPLOAD_MESSAGES, uploadDocument } from "@/lib/documents/storage";
import { userMessage } from "@/lib/errors";
import { CHECK_FIELDS, formError, formValues, parseForm, type FormState } from "@/lib/forms";
import { createClient } from "@/lib/supabase/server";

// What an organisation's admins do on the checks pages: name a safeguarding lead, upload
// and delete documents, and ask us to look again after a rejection.
//
// Each action works out the organisation from who is signed in (requireEmployer), never
// from the form, and refuses anyone who is not one of its admins. The database checks
// again; where it would let any member through (uploading and deleting documents), this
// refusal is the rule.

// Where every change on the checks pages ends. The pages the browser has kept show the
// checklist, the organisation's card and the dashboard's first steps as they were; they are
// thrown away first, so the back button shows them as they now are.
function changedGoTo(notice: string): never {
  revalidatePath("/", "layout");
  redirect(`/employer/organisation/verification?notice=${notice}`);
}

const ADMINS_ONLY = {
  lead: "Only your organisation's admins can change the safeguarding lead.",
  upload: "Only your organisation's admins can upload documents.",
  remove: "Only your organisation's admins can delete documents.",
  resubmit: "Only your organisation's admins can ask us to check again.",
};

export async function saveSafeguardingLead(_state: FormState, formData: FormData): Promise<FormState> {
  const { organisation, isOrganisationAdmin } = await requireEmployer();
  if (!isOrganisationAdmin) return formError(ADMINS_ONLY.lead, formData);

  const parsed = parseForm(safeguardingLeadSchema, formData);
  if (parsed.state) return parsed.state;

  // For anyone but an admin the database quietly changes nothing, so the rows are counted.
  const supabase = await createClient();
  const saved = await supabase
    .from("employers")
    .update(parsed.data)
    .eq("organisation_id", organisation.id)
    .select("organisation_id");
  if (saved.error) return formError(userMessage(saved.error), formData);
  if (saved.data.length === 0) return formError(ADMINS_ONLY.lead, formData);

  changedGoTo("safeguarding-lead-saved");
}

export async function uploadInsurance(_state: FormState, formData: FormData): Promise<FormState> {
  return upload("insurance", formData);
}

export async function uploadRiskAssessment(_state: FormState, formData: FormData): Promise<FormState> {
  return upload("risk_assessment", formData);
}

// The kind of document comes from which action was called, not from the form, so a form
// cannot be altered to file a document as something else.
async function upload(kind: "insurance" | "risk_assessment", formData: FormData): Promise<FormState> {
  const { organisation, isOrganisationAdmin } = await requireEmployer();
  if (!isOrganisationAdmin) return formError(ADMINS_ONLY.upload, formData);

  // The date and the file are both checked before anything is sent back, so the person
  // hears about every problem at once: the file has to be chosen again each time.
  const fieldErrors: Record<string, string> = {};
  let expiresOn: string | null = null;
  if (kind === "insurance") {
    const parsed = parseForm(insuranceUploadSchema(), formData);
    if (parsed.state) Object.assign(fieldErrors, parsed.state.fieldErrors);
    else expiresOn = parsed.data.expires_on;
  }
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) fieldErrors.file = UPLOAD_MESSAGES.empty;
  if (!(file instanceof File) || Object.keys(fieldErrors).length > 0) {
    return { message: CHECK_FIELDS, fieldErrors, values: formValues(formData) };
  }

  const result = await uploadDocument(await createClient(), { organisationId: organisation.id, kind, file, expiresOn });
  if (!result.ok) {
    const message = UPLOAD_MESSAGES[result.reason];
    // A problem with the file itself is shown beside the file box; anything else above the form.
    return result.reason === "too_large" || result.reason === "wrong_type" || result.reason === "empty"
      ? { message: CHECK_FIELDS, fieldErrors: { file: message }, values: formValues(formData) }
      : formError(message, formData);
  }

  changedGoTo(kind === "insurance" ? "insurance-uploaded" : "risk-assessment-uploaded");
}

// Deletes a document that has not been checked yet. The form is on a confirmation page of
// its own (documents/[id]/delete).
export async function deleteDocumentAction(_state: FormState, formData: FormData): Promise<FormState> {
  const { organisation, isOrganisationAdmin } = await requireEmployer();
  if (!isOrganisationAdmin) return formError(ADMINS_ONLY.remove);

  const documentId = formData.get("document_id");
  if (!isUuid(documentId)) return formError(DELETE_MESSAGES.not_found);

  const result = await deleteDocument(await createClient(), organisation.id, documentId);
  if (!result.ok) return formError(DELETE_MESSAGES[result.reason]);

  changedGoTo("document-deleted");
}

// After a rejection: the organisation's admin has changed what the reason asked for and
// wants us to look again. The database moves it back to "waiting" and tells our admins.
export async function askToBeCheckedAgain(): Promise<FormState> {
  const { organisation, isOrganisationAdmin } = await requireEmployer();
  if (!isOrganisationAdmin) return formError(ADMINS_ONLY.resubmit);

  const supabase = await createClient();
  const { error } = await supabase.rpc("resubmit_organisation", { p_organisation_id: organisation.id });
  if (error) return formError(userMessage(error));

  changedGoTo("sent-for-checking");
}
