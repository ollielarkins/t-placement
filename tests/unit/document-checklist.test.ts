import { describe, expect, it } from "vitest";
import {
  addDays,
  checklistFor,
  documentState,
  documentStatusText,
  insuranceWarning,
  londonDate,
  nothingLeftToDo,
  type DocumentSummary,
  type EmployerFacts,
} from "@/lib/documents/checklist";

const TODAY = "2026-12-03";

let next = 0;
function document(fields: Partial<DocumentSummary>): DocumentSummary {
  next += 1;
  return {
    id: `00000000-0000-4000-8000-${String(next).padStart(12, "0")}`,
    kind: "insurance",
    file_name: "certificate.pdf",
    expires_on: "2027-06-30",
    checked_at: null,
    created_at: "2026-11-20T10:00:00+00:00",
    ...fields,
  };
}

const CHECKED = "2026-11-25T09:30:00+00:00";

const employer = (fields: Partial<EmployerFacts> = {}): EmployerFacts => ({
  companies_house_number: "01234567",
  charity_number: null,
  safeguarding_lead_name: "Jo Safeguard",
  safeguarding_lead_email: "safeguarding@example.test",
  ...fields,
});

describe("where one document stands", () => {
  it("waits to be checked until someone at T-Placement has looked at it", () => {
    const waiting = document({});
    expect(documentState(waiting, TODAY)).toBe("waiting");
    expect(documentStatusText(waiting, TODAY)).toBe("Waiting to be checked");
  });

  it("says when it was checked, as a UK date", () => {
    expect(documentStatusText(document({ checked_at: CHECKED }), TODAY)).toBe("Checked on 25 November 2026");
    // Half past midnight in a British summer is still the day before in UTC.
    const summer = document({ checked_at: "2026-06-30T23:30:00+00:00", expires_on: "2027-06-30" });
    expect(documentStatusText(summer, TODAY)).toBe("Checked on 1 July 2026");
  });

  it("is good up to and including the day insurance runs out, and expired the day after", () => {
    expect(documentState(document({ checked_at: CHECKED, expires_on: TODAY }), TODAY)).toBe("checked");
    const expired = document({ checked_at: CHECKED, expires_on: "2026-12-02" });
    expect(documentState(expired, TODAY)).toBe("expired");
    expect(documentStatusText(expired, TODAY)).toBe("Expired on 2 December 2026");
  });

  it("calls unchecked insurance expired too once its date has passed", () => {
    expect(documentStatusText(document({ expires_on: "2026-01-31" }), TODAY)).toBe("Expired on 31 January 2026");
  });

  it("never expires a risk assessment: only insurance runs out", () => {
    const assessment = document({ kind: "risk_assessment", expires_on: "2020-01-01", checked_at: CHECKED });
    expect(documentState(assessment, TODAY)).toBe("checked");
    expect(documentState(document({ kind: "risk_assessment", expires_on: null }), TODAY)).toBe("waiting");
  });

  it("turns a moment into the UK's date", () => {
    expect(londonDate("2026-12-31T23:59:00Z")).toBe("2026-12-31");
    expect(londonDate("2026-07-31T23:30:00Z")).toBe("2026-08-01");
    expect(londonDate("not a date")).toBe("");
  });
});

describe("the checklist", () => {
  it("starts with everything to do, and the registration number only recommended", () => {
    const blank = employer({ companies_house_number: null, safeguarding_lead_name: null, safeguarding_lead_email: null });
    expect(checklistFor(blank, [], TODAY)).toEqual({
      registration: "recommended",
      safeguardingLead: "todo",
      insurance: "todo",
      riskAssessment: "todo",
    });
    expect(checklistFor(null, [], TODAY).safeguardingLead).toBe("todo");
  });

  it("counts a Companies House number or a charity number", () => {
    expect(checklistFor(employer(), [], TODAY).registration).toBe("done");
    expect(checklistFor(employer({ companies_house_number: null, charity_number: "1234567" }), [], TODAY).registration).toBe("done");
    expect(checklistFor(employer({ companies_house_number: "  ", charity_number: "" }), [], TODAY).registration).toBe("recommended");
  });

  it("needs both a name and an email address for the safeguarding lead", () => {
    expect(checklistFor(employer(), [], TODAY).safeguardingLead).toBe("done");
    expect(checklistFor(employer({ safeguarding_lead_email: null }), [], TODAY).safeguardingLead).toBe("todo");
    expect(checklistFor(employer({ safeguarding_lead_name: " " }), [], TODAY).safeguardingLead).toBe("todo");
  });

  it("shows a document as waiting once uploaded and done once checked", () => {
    const uploaded = [document({}), document({ kind: "risk_assessment", expires_on: null })];
    expect(checklistFor(employer(), uploaded, TODAY)).toMatchObject({ insurance: "waiting", riskAssessment: "waiting" });

    const checked = uploaded.map((each) => ({ ...each, checked_at: CHECKED }));
    expect(checklistFor(employer(), checked, TODAY)).toMatchObject({ insurance: "done", riskAssessment: "done" });
  });

  it("goes back to to-do when the only insurance has run out", () => {
    const old = document({ checked_at: CHECKED, expires_on: "2026-12-02" });
    expect(checklistFor(employer(), [old], TODAY).insurance).toBe("todo");
    // An unchecked certificate that has already run out is not waiting for anything.
    expect(checklistFor(employer(), [document({ expires_on: "2026-12-02" })], TODAY).insurance).toBe("todo");
  });

  it("is waiting when a new certificate has been uploaded to replace one that ran out", () => {
    const old = document({ checked_at: CHECKED, expires_on: "2026-12-02" });
    const replacement = document({ expires_on: "2027-12-02" });
    expect(checklistFor(employer(), [old, replacement], TODAY).insurance).toBe("waiting");
  });

  it("stays done while any checked insurance is in date", () => {
    const old = document({ checked_at: CHECKED, expires_on: "2026-12-02" });
    const current = document({ checked_at: CHECKED, expires_on: "2027-12-02" });
    expect(checklistFor(employer(), [old, current, document({})], TODAY).insurance).toBe("done");
  });

  it("does not count a document of one kind towards another", () => {
    const other = document({ kind: "other", checked_at: CHECKED });
    expect(checklistFor(employer(), [other], TODAY)).toMatchObject({ insurance: "todo", riskAssessment: "todo" });
  });

  it("knows when nothing more is needed from the employer", () => {
    const uploaded = [document({}), document({ kind: "risk_assessment", expires_on: null })];
    expect(nothingLeftToDo(checklistFor(employer(), uploaded, TODAY))).toBe(true);
    expect(nothingLeftToDo(checklistFor(employer(), [document({})], TODAY))).toBe(false);
    expect(nothingLeftToDo(checklistFor(employer({ safeguarding_lead_name: null }), uploaded, TODAY))).toBe(false);
    // The registration number is asked for, not required.
    expect(nothingLeftToDo(checklistFor(employer({ companies_house_number: null }), uploaded, TODAY))).toBe(true);
  });
});

describe("warning that insurance is running out", () => {
  it("adds days across the end of a month and a year", () => {
    expect(addDays("2026-12-03", 30)).toBe("2027-01-02");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
  });

  it("says nothing before any insurance has been checked", () => {
    expect(insuranceWarning([], TODAY)).toBeNull();
    expect(insuranceWarning([document({ expires_on: "2026-12-10" })], TODAY)).toBeNull();
  });

  it("says nothing while the checked insurance has more than 30 days left", () => {
    expect(insuranceWarning([document({ checked_at: CHECKED, expires_on: "2027-01-03" })], TODAY)).toBeNull();
  });

  it("warns from 30 days before, up to and including the last day", () => {
    expect(insuranceWarning([document({ checked_at: CHECKED, expires_on: "2027-01-02" })], TODAY)).toEqual({
      kind: "expiring",
      expiresOn: "2027-01-02",
      replacementUploadedOn: null,
    });
    expect(insuranceWarning([document({ checked_at: CHECKED, expires_on: TODAY })], TODAY)?.kind).toBe("expiring");
  });

  it("says it has run out from the day after", () => {
    expect(insuranceWarning([document({ checked_at: CHECKED, expires_on: "2026-12-02" })], TODAY)).toEqual({
      kind: "expired",
      expiresOn: "2026-12-02",
      replacementUploadedOn: null,
    });
  });

  it("goes by the checked certificate that lasts longest", () => {
    const old = document({ checked_at: CHECKED, expires_on: "2026-12-02" });
    const current = document({ checked_at: CHECKED, expires_on: "2027-12-02" });
    expect(insuranceWarning([old, current], TODAY)).toBeNull();
  });

  it("mentions a newer certificate that is waiting to be checked", () => {
    const old = document({ checked_at: CHECKED, expires_on: "2026-12-10" });
    const replacement = document({ expires_on: "2027-12-10", created_at: "2026-12-01T23:30:00+00:00" });
    expect(insuranceWarning([old, replacement], TODAY)).toEqual({
      kind: "expiring",
      expiresOn: "2026-12-10",
      replacementUploadedOn: "2026-12-01",
    });
  });

  it("does not count an upload that lasts no longer, or has itself run out, as a replacement", () => {
    const old = document({ checked_at: CHECKED, expires_on: "2026-12-10" });
    expect(insuranceWarning([old, document({ expires_on: "2026-12-10" })], TODAY)?.replacementUploadedOn).toBeNull();
    expect(insuranceWarning([old, document({ expires_on: "2026-11-30" })], TODAY)?.replacementUploadedOn).toBeNull();
  });

  it("ignores other kinds of document", () => {
    expect(insuranceWarning([document({ kind: "risk_assessment", checked_at: CHECKED, expires_on: "2026-12-02" })], TODAY)).toBeNull();
  });
});
