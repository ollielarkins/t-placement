import { formatDate, todayInLondon } from "@/lib/format";
import type { Database } from "@/lib/supabase/database.types";

// What an employer has to give us before it can be verified, and where each thing stands.
// The employer's checks page and T-Placement's own queue both read it from here, so the
// two can never disagree about what "done" means.
//
// The database is the judge (admin_set_organisation_status): an employer can be verified
// once it has a safeguarding lead with a name and an email address, a checked insurance
// document that has not run out, and a checked risk assessment. A Companies House or
// charity number is asked for but not required. Only insurance runs out.

export type DocumentKind = Database["public"]["Enums"]["document_kind"];

export type DocumentSummary = {
  id: string;
  kind: DocumentKind;
  file_name: string;
  // Dates are written as the database writes them: 2027-01-18.
  expires_on: string | null;
  checked_at: string | null;
  created_at: string;
};

// The three facts that decide where a document stands. Lists that only need to count
// documents (T-Placement's queue of employers) read just these.
export type DocumentFacts = Pick<DocumentSummary, "kind" | "expires_on" | "checked_at">;

export type EmployerFacts = {
  companies_house_number: string | null;
  charity_number: string | null;
  safeguarding_lead_name: string | null;
  safeguarding_lead_email: string | null;
};

export type DocumentState = "waiting" | "checked" | "expired";

// Insurance whose date has passed is expired whether or not it was ever checked: it can no
// longer count, and an unchecked one can no longer be checked. It is good up to and
// including the date itself, which is how the database counts too.
export function documentState(document: DocumentFacts, today: string): DocumentState {
  if (document.kind === "insurance" && document.expires_on && document.expires_on < today) return "expired";
  return document.checked_at ? "checked" : "waiting";
}

// "Waiting to be checked", "Checked on 3 December 2026" or "Expired on 1 November 2026".
export function documentStatusText(document: DocumentFacts, today: string): string {
  const state = documentState(document, today);
  if (state === "expired") return `Expired on ${formatDate(document.expires_on)}`;
  if (state === "checked" && document.checked_at) return `Checked on ${formatDate(londonDate(document.checked_at))}`;
  return "Waiting to be checked";
}

// The UK date of a moment in time, as the database writes dates.
export function londonDate(moment: string): string {
  const date = new Date(moment);
  return Number.isNaN(date.getTime()) ? "" : todayInLondon(date);
}

export type StepState = "done" | "waiting" | "todo";

export type Checklist = {
  // Asked for, not required: "recommended" when missing.
  registration: "done" | "recommended";
  safeguardingLead: "done" | "todo";
  insurance: StepState;
  riskAssessment: StepState;
};

const filled = (value: string | null | undefined) => Boolean(value && value.trim());

// Done: something of this kind has been checked and still counts. Waiting: nothing counts
// yet, but something has been uploaded that we could still check. To do: neither.
function documentStep(documents: DocumentFacts[], kind: DocumentKind, today: string): StepState {
  const states = documents.filter((document) => document.kind === kind).map((document) => documentState(document, today));
  if (states.includes("checked")) return "done";
  return states.includes("waiting") ? "waiting" : "todo";
}

export function checklistFor(employer: EmployerFacts | null, documents: DocumentFacts[], today: string): Checklist {
  return {
    registration: filled(employer?.companies_house_number) || filled(employer?.charity_number) ? "done" : "recommended",
    safeguardingLead:
      filled(employer?.safeguarding_lead_name) && filled(employer?.safeguarding_lead_email) ? "done" : "todo",
    insurance: documentStep(documents, "insurance", today),
    riskAssessment: documentStep(documents, "risk_assessment", today),
  };
}

// True once nothing more is needed from the employer: every required thing is either done
// or with us to check. (The registration number is asked for, not required.)
export function nothingLeftToDo(checklist: Checklist): boolean {
  return [checklist.safeguardingLead, checklist.insurance, checklist.riskAssessment].every((state) => state !== "todo");
}

export const INSURANCE_WARNING_DAYS = 30;

export type InsuranceWarning = {
  // "expired": the newest checked insurance has run out. "expiring": it runs out within 30 days.
  kind: "expired" | "expiring";
  expiresOn: string;
  // When a certificate that lasts longer was uploaded, if one is waiting for us to check.
  replacementUploadedOn: string | null;
};

// Adds days to a database date.
export function addDays(date: string, days: number): string {
  const moment = new Date(`${date}T00:00:00Z`);
  moment.setUTCDate(moment.getUTCDate() + days);
  return moment.toISOString().slice(0, 10);
}

// Whether to warn that the insurance is about to run out or has. "The insurance" is the
// checked certificate that lasts longest: an older one running out does not matter while a
// newer one is in date. Nothing is said until some insurance has been checked: before
// that the checklist already asks for it.
export function insuranceWarning(documents: DocumentSummary[], today: string): InsuranceWarning | null {
  const insurance = documents.filter((document) => document.kind === "insurance");
  const newestChecked = insurance
    .filter((document) => document.checked_at)
    .map((document) => document.expires_on)
    .filter((date): date is string => date !== null)
    .sort()
    .at(-1);
  if (!newestChecked || newestChecked > addDays(today, INSURANCE_WARNING_DAYS)) return null;

  const replacement = insurance
    .filter((document) => documentState(document, today) === "waiting")
    .filter((document) => document.expires_on !== null && document.expires_on > newestChecked)
    .map((document) => document.created_at)
    .sort()
    .at(-1);
  return {
    kind: newestChecked < today ? "expired" : "expiring",
    expiresOn: newestChecked,
    replacementUploadedOn: replacement ? londonDate(replacement) : null,
  };
}
