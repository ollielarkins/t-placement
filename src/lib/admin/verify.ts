import { userMessage } from "@/lib/errors";
import type { ServerClient } from "@/lib/supabase/server";

// Verifying an employer.
//
// An admin verifies what they have just read: a named organisation with these numbers and
// this safeguarding lead. The employer can change those details right up to the moment of
// verification, so the form carries what the admin was shown and verifyEmployer refuses if
// any of it is different now.
//
// This is the only place the app marks an employer as verified. The database is due to
// take over the comparison (a function that is given the details the admin saw and checks
// them in the same step as the change), which also closes the moment between the read and
// the change below. When it does, verifyEmployer is the one function to replace.

export const DETAILS_CHANGED = "These details changed after you opened this page. Check them again.";

// What the admin checks by hand and the verify form sends back.
export const SEEN_FIELDS = [
  "name",
  "companies_house_number",
  "charity_number",
  "safeguarding_lead_name",
  "safeguarding_lead_email",
] as const;

export type SeenField = (typeof SEEN_FIELDS)[number];
export type SeenDetails = Record<SeenField, string>;

type EmployerDetails = {
  name: string;
  employer: {
    companies_house_number: string | null;
    charity_number: string | null;
    safeguarding_lead_name: string | null;
    safeguarding_lead_email: string | null;
  } | null;
};

// The details as they are now, with "not given" written as an empty answer.
export function detailsToCheck(organisation: EmployerDetails): SeenDetails {
  return {
    name: organisation.name,
    companies_house_number: organisation.employer?.companies_house_number ?? "",
    charity_number: organisation.employer?.charity_number ?? "",
    safeguarding_lead_name: organisation.employer?.safeguarding_lead_name ?? "",
    safeguarding_lead_email: organisation.employer?.safeguarding_lead_email ?? "",
  };
}

// The name of the hidden form field that carries each detail.
export const seenFieldName = (field: SeenField) => `seen_${field}`;

// The details the admin was shown, read back from the form. Null when any are missing,
// which only happens if the form was not sent by our page.
export function seenDetailsFrom(formData: FormData): SeenDetails | null {
  const seen = {} as SeenDetails;
  for (const field of SEEN_FIELDS) {
    const value = formData.get(seenFieldName(field));
    if (typeof value !== "string") return null;
    seen[field] = value;
  }
  return seen;
}

// A browser sends line breaks in a form as two characters. Nothing else is tidied: a
// different capital letter or an extra space is a change the admin has not seen.
const asSent = (value: string) => value.replace(/\r\n?/g, "\n");

export function sameDetails(seen: SeenDetails, current: SeenDetails): boolean {
  return SEEN_FIELDS.every((field) => asSent(seen[field]) === asSent(current[field]));
}

export type VerifyResult = { ok: true } | { ok: false; message: string };

// Marks the employer as verified, if its details are still the ones the admin was shown.
// The database then makes its own checks (a safeguarding lead, checked insurance that has
// not run out, a checked risk assessment) and its message is passed on when it refuses.
export async function verifyEmployer(supabase: ServerClient, organisationId: string, seen: SeenDetails): Promise<VerifyResult> {
  const current = await supabase
    .from("organisations")
    .select("name, employer:employers(companies_house_number, charity_number, safeguarding_lead_name, safeguarding_lead_email)")
    .eq("id", organisationId)
    .eq("type", "employer")
    .maybeSingle();
  if (current.error) return { ok: false, message: userMessage(current.error) };
  if (!current.data) return { ok: false, message: "Organisation not found." };
  if (!sameDetails(seen, detailsToCheck(current.data))) return { ok: false, message: DETAILS_CHANGED };

  const { error } = await supabase.rpc("admin_set_organisation_status", {
    p_organisation_id: organisationId,
    p_status: "verified",
  });
  return error ? { ok: false, message: userMessage(error) } : { ok: true };
}
