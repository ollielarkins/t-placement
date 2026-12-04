import { describe, expect, it } from "vitest";
import { insuranceUploadSchema, parseDateInput, safeguardingLeadSchema } from "@/lib/documents/forms";

const errorsFor = (schema: { safeParse: (value: unknown) => { success: boolean; error?: { issues: { path: PropertyKey[]; message: string }[] } } }, answers: unknown) => {
  const result = schema.safeParse(answers);
  return result.success ? {} : Object.fromEntries((result.error?.issues ?? []).map((issue) => [String(issue.path[0]), issue.message]));
};

describe("reading a date from a form", () => {
  it("reads what a date box sends", () => {
    expect(parseDateInput("2027-12-31")).toBe("2027-12-31");
    expect(parseDateInput(" 2027-01-05 ")).toBe("2027-01-05");
  });

  it("reads a date typed the British way, day first", () => {
    expect(parseDateInput("31/12/2027")).toBe("2027-12-31");
    expect(parseDateInput("5/1/2027")).toBe("2027-01-05");
    expect(parseDateInput("05-01-2027")).toBe("2027-01-05");
    expect(parseDateInput("5.1.2027")).toBe("2027-01-05");
    expect(parseDateInput("5 1 2027")).toBe("2027-01-05");
  });

  it.each([
    "",
    "soon",
    "2027-02-30",
    "31/02/2027",
    "2027-13-01",
    "00/01/2027",
    "12/31/2027",
    "31/12/27",
    "2027-12-31T00:00:00Z",
    "2027-12-31; drop table",
    "0001-01-01",
    "9999-12-31",
  ])("refuses %j", (value) => {
    expect(parseDateInput(value)).toBeNull();
  });

  it("knows about leap years", () => {
    expect(parseDateInput("29/02/2028")).toBe("2028-02-29");
    expect(parseDateInput("29/02/2027")).toBeNull();
  });
});

describe("the date insurance runs out", () => {
  const schema = insuranceUploadSchema("2026-12-03");

  it("must be given", () => {
    expect(errorsFor(schema, { expires_on: "" })).toEqual({ expires_on: "Enter the date the insurance runs out, like 31/12/2027" });
    expect(errorsFor(schema, {})).toEqual({ expires_on: "Enter the date the insurance runs out, like 31/12/2027" });
    expect(errorsFor(schema, { expires_on: "next year" })).toEqual({
      expires_on: "Enter the date the insurance runs out, like 31/12/2027",
    });
  });

  it("must be after today", () => {
    const inThePast = { expires_on: "The date the insurance runs out must be in the future" };
    expect(errorsFor(schema, { expires_on: "2026-12-02" })).toEqual(inThePast);
    expect(errorsFor(schema, { expires_on: "2026-12-03" })).toEqual(inThePast);
    expect(schema.parse({ expires_on: "2026-12-04" })).toEqual({ expires_on: "2026-12-04" });
  });

  it("is stored the way the database writes dates, however it was typed", () => {
    expect(schema.parse({ expires_on: "31/12/2027" })).toEqual({ expires_on: "2027-12-31" });
  });
});

describe("the safeguarding lead", () => {
  const good = {
    safeguarding_lead_name: "Jo Safeguard",
    safeguarding_lead_email: "jo@example.test",
    safeguarding_lead_phone: "01234 567890",
  };

  it("accepts a name, an email address and a phone number", () => {
    expect(safeguardingLeadSchema.parse(good)).toEqual(good);
  });

  it("does not need a phone number", () => {
    expect(safeguardingLeadSchema.parse({ ...good, safeguarding_lead_phone: "" }).safeguarding_lead_phone).toBeNull();
    const withoutPhone = { safeguarding_lead_name: good.safeguarding_lead_name, safeguarding_lead_email: good.safeguarding_lead_email };
    expect(safeguardingLeadSchema.parse(withoutPhone).safeguarding_lead_phone).toBeNull();
  });

  it("needs a name and an email address", () => {
    expect(errorsFor(safeguardingLeadSchema, { safeguarding_lead_name: "", safeguarding_lead_email: "" })).toEqual({
      safeguarding_lead_name: "Enter the safeguarding lead's full name",
      safeguarding_lead_email: "Enter the safeguarding lead's email address",
    });
    expect(errorsFor(safeguardingLeadSchema, {})).toEqual({
      safeguarding_lead_name: "Enter the safeguarding lead's full name",
      safeguarding_lead_email: "Enter the safeguarding lead's email address",
    });
    expect(errorsFor(safeguardingLeadSchema, { ...good, safeguarding_lead_name: "\u200b\u00a0" })).toEqual({
      safeguarding_lead_name: "Enter the safeguarding lead's full name",
    });
  });

  it("checks the email address looks like one", () => {
    expect(errorsFor(safeguardingLeadSchema, { ...good, safeguarding_lead_email: "jo at example" })).toEqual({
      safeguarding_lead_email: "Enter an email address in the correct format, like name@example.com",
    });
  });

  it.each(["+44 1234 567890", "(01234) 567-890", "01234 567890 x12", "07700900123"])("accepts the phone number %s", (phone) => {
    expect(safeguardingLeadSchema.parse({ ...good, safeguarding_lead_phone: phone }).safeguarding_lead_phone).toBe(phone);
  });

  it.each(["call the office", "12345", "<script>alert(1)</script>", "x1234567"])("refuses the phone number %s", (phone) => {
    expect(errorsFor(safeguardingLeadSchema, { ...good, safeguarding_lead_phone: phone })).toEqual({
      safeguarding_lead_phone: "Enter a phone number, like 01234 567890",
    });
  });

  it("refuses answers that are too long", () => {
    expect(errorsFor(safeguardingLeadSchema, { ...good, safeguarding_lead_name: "a".repeat(201) })).toEqual({
      safeguarding_lead_name: "Enter a shorter name, 200 characters or fewer",
    });
    expect(errorsFor(safeguardingLeadSchema, { ...good, safeguarding_lead_phone: "0".repeat(31) })).toEqual({
      safeguarding_lead_phone: "Enter a shorter phone number, 30 characters or fewer",
    });
  });
});
