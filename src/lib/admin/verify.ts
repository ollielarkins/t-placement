import { userMessage } from "@/lib/errors";
import type { ServerClient } from "@/lib/supabase/server";

// Verifying an employer.
//
// An admin verifies what they have just read: a named organisation at this address, with
// these numbers and this safeguarding lead. The employer can change any of that right up
// to the moment of verification. So the form carries the versions of what the admin was
// shown, and the database refuses if either has moved on.
//
// A version is the time a row was last changed, exactly as the database wrote it. There
// are two: the organisation's (its name, address and status) and the employer's own (its
// numbers and its safeguarding lead). The database compares them and makes the change in
// one step (admin_verify_employer), so there is no moment between the check and the
// change for an edit to slip through. Nothing else can mark an employer as verified.

export const DETAILS_CHANGED = "These details changed after you opened this page. Check them again.";

export type SeenVersions = { organisation: string; employer: string };

// The hidden form fields that carry the two versions.
export const VERSION_FIELDS = {
  organisation: "seen_organisation_version",
  employer: "seen_employer_version",
} as const;

// A time as the database writes it, to the microsecond: 2026-12-04T05:15:06.123456+00:00.
// It is sent back as the same text. It must never pass through a JavaScript date, which
// keeps only milliseconds and would make every employer look as if it had just changed.
const VERSION = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}(:?\d{2})?)$/;

// The versions of the details on the admin's page. Null for an organisation with no
// employer details, which cannot be verified anyway.
export function versionsOf(organisation: { updated_at: string; employer: { updated_at: string } | null }): SeenVersions | null {
  if (!organisation.employer) return null;
  return { organisation: organisation.updated_at, employer: organisation.employer.updated_at };
}

// The versions the admin was shown, read back from the form. Null when either is missing
// or is not a time, which only happens if the form was not sent by our page.
export function seenVersionsFrom(formData: FormData): SeenVersions | null {
  const organisation = formData.get(VERSION_FIELDS.organisation);
  const employer = formData.get(VERSION_FIELDS.employer);
  if (typeof organisation !== "string" || typeof employer !== "string") return null;
  if (!VERSION.test(organisation) || !VERSION.test(employer)) return null;
  return { organisation, employer };
}

export type VerifyResult = { ok: true } | { ok: false; message: string };

// Marks the employer as verified, if its details are still the ones the admin was shown.
// The database also makes its own checks (a safeguarding lead, checked insurance that has
// not run out, a checked risk assessment). Its message is passed on when it refuses.
export async function verifyEmployer(supabase: ServerClient, organisationId: string, seen: SeenVersions): Promise<VerifyResult> {
  const { error } = await supabase.rpc("admin_verify_employer", {
    p_organisation_id: organisationId,
    p_organisation_version: seen.organisation,
    p_employer_version: seen.employer,
  });
  return error ? { ok: false, message: userMessage(error) } : { ok: true };
}
