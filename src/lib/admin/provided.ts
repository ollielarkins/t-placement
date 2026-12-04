import {
  checklistFor,
  documentState,
  type DocumentFacts,
  type EmployerFacts,
} from "@/lib/documents/checklist";

// What an employer has given us so far, as T-Placement's own pages show it: the queue of
// employers and the page where one is decided. It is read from the same checklist the
// employer sees (src/lib/documents/checklist.ts), so the two cannot disagree.

export type Provided = {
  // A Companies House or charity number: asked for, not required.
  registration: "given" | "missing";
  safeguardingLead: "given" | "missing";
  // "expired": the only insurance we have has run out.
  insurance: "checked" | "to_check" | "expired" | "missing";
  riskAssessment: "checked" | "to_check" | "missing";
};

export function whatIsProvided(employer: EmployerFacts | null, documents: DocumentFacts[], today: string): Provided {
  const checklist = checklistFor(employer, documents, today);
  const insuranceHasRunOut = documents.some(
    (document) => document.kind === "insurance" && documentState(document, today) === "expired",
  );
  return {
    registration: checklist.registration === "done" ? "given" : "missing",
    safeguardingLead: checklist.safeguardingLead === "done" ? "given" : "missing",
    insurance:
      checklist.insurance === "done"
        ? "checked"
        : checklist.insurance === "waiting"
          ? "to_check"
          : insuranceHasRunOut
            ? "expired"
            : "missing",
    riskAssessment:
      checklist.riskAssessment === "done" ? "checked" : checklist.riskAssessment === "waiting" ? "to_check" : "missing",
  };
}

// What still stands between this employer and being verified, each as the end of the
// sentence "It still needs …". Empty when nothing does. The database makes the same three
// checks when an admin presses Verify (admin_set_organisation_status) and has the last word.
export function stillNeeded(provided: Provided): string[] {
  const needed: string[] = [];
  if (provided.safeguardingLead !== "given") needed.push("a safeguarding lead with a name and an email address");
  if (provided.insurance === "to_check") needed.push("its insurance to be checked");
  else if (provided.insurance === "expired") needed.push("insurance that has not run out");
  else if (provided.insurance === "missing") needed.push("an insurance certificate");
  if (provided.riskAssessment === "to_check") needed.push("its risk assessment to be checked");
  else if (provided.riskAssessment === "missing") needed.push("a risk assessment");
  return needed;
}

export function readyToVerify(provided: Provided): boolean {
  return stillNeeded(provided).length === 0;
}
