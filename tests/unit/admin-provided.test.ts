import { describe, expect, it } from "vitest";
import { readyToVerify, stillNeeded, whatIsProvided } from "@/lib/admin/provided";

const TODAY = "2026-12-03";

const lead = {
  companies_house_number: null,
  charity_number: null,
  safeguarding_lead_name: "Jo Safeguard",
  safeguarding_lead_email: "jo@example.test",
};

const insurance = (expires_on: string | null, checked_at: string | null = null) =>
  ({ kind: "insurance", expires_on, checked_at }) as const;
const riskAssessment = (checked_at: string | null = null) => ({ kind: "risk_assessment", expires_on: null, checked_at }) as const;
const CHECKED = "2026-12-01T10:00:00Z";

describe("what an employer has given us, as the admin pages show it", () => {
  it("starts with nothing", () => {
    const provided = whatIsProvided(null, [], TODAY);
    expect(provided).toEqual({ registration: "missing", safeguardingLead: "missing", insurance: "missing", riskAssessment: "missing" });
    expect(readyToVerify(provided)).toBe(false);
    expect(stillNeeded(provided)).toEqual([
      "a safeguarding lead with a name and an email address",
      "an insurance certificate",
      "a risk assessment",
    ]);
  });

  it("shows documents that have been uploaded as waiting for us", () => {
    const provided = whatIsProvided(lead, [insurance("2027-06-01"), riskAssessment()], TODAY);
    expect(provided).toMatchObject({ safeguardingLead: "given", insurance: "to_check", riskAssessment: "to_check" });
    expect(stillNeeded(provided)).toEqual(["its insurance to be checked", "its risk assessment to be checked"]);
  });

  it("is ready once the lead is given and both documents are checked", () => {
    const provided = whatIsProvided(lead, [insurance("2027-06-01", CHECKED), riskAssessment(CHECKED)], TODAY);
    expect(provided).toMatchObject({ safeguardingLead: "given", insurance: "checked", riskAssessment: "checked" });
    expect(stillNeeded(provided)).toEqual([]);
    expect(readyToVerify(provided)).toBe(true);
  });

  it("does not need a Companies House or charity number", () => {
    const withNumber = whatIsProvided({ ...lead, charity_number: "1234567" }, [], TODAY);
    expect(withNumber.registration).toBe("given");
    const without = whatIsProvided(lead, [insurance("2027-06-01", CHECKED), riskAssessment(CHECKED)], TODAY);
    expect(without.registration).toBe("missing");
    expect(readyToVerify(without)).toBe(true);
  });

  it("needs a name and an email address for the safeguarding lead, not one of them", () => {
    for (const half of [
      { ...lead, safeguarding_lead_name: " " },
      { ...lead, safeguarding_lead_email: null },
    ]) {
      expect(whatIsProvided(half, [], TODAY).safeguardingLead).toBe("missing");
    }
  });

  it("says insurance has expired when the only insurance we have has run out", () => {
    const provided = whatIsProvided(lead, [insurance("2026-12-02", CHECKED), riskAssessment(CHECKED)], TODAY);
    expect(provided.insurance).toBe("expired");
    expect(stillNeeded(provided)).toEqual(["insurance that has not run out"]);
    expect(readyToVerify(provided)).toBe(false);
  });

  it("counts insurance on its last day", () => {
    expect(whatIsProvided(lead, [insurance(TODAY, CHECKED)], TODAY).insurance).toBe("checked");
  });

  it("looks past an expired certificate to a newer one", () => {
    expect(whatIsProvided(lead, [insurance("2026-01-01", CHECKED), insurance("2027-06-01")], TODAY).insurance).toBe("to_check");
    expect(whatIsProvided(lead, [insurance("2026-01-01", CHECKED), insurance("2027-06-01", CHECKED)], TODAY).insurance).toBe("checked");
  });

  it("ignores other kinds of document", () => {
    const other = { kind: "other", expires_on: null, checked_at: CHECKED } as const;
    expect(whatIsProvided(lead, [other], TODAY)).toMatchObject({ insurance: "missing", riskAssessment: "missing" });
  });
});
