import { describe, expect, it } from "vitest";
import { organisationSchema } from "@/lib/organisation-form";

const good = {
  name: "Example Engineering Ltd",
  address_line1: "1 Example Street",
  town: "Bedford",
  postcode: "mk401ab",
  region: "east_of_england",
};

const errorsFor = (answers: Record<string, string>) => {
  const result = organisationSchema.safeParse(answers);
  return result.success ? {} : Object.fromEntries(result.error.issues.map((issue) => [String(issue.path[0]), issue.message]));
};

describe("the organisation questions", () => {
  it("accepts the required answers alone, and stores what was left out as nothing", () => {
    expect(organisationSchema.parse(good)).toEqual({
      ...good,
      postcode: "MK40 1AB",
      website: null,
      sector: null,
      size_band: null,
      companies_house_number: null,
      charity_number: null,
    });
  });

  it("treats empty optional answers the same as missing ones", () => {
    const parsed = organisationSchema.parse({
      ...good,
      website: "",
      sector: "",
      size_band: "",
      companies_house_number: "",
      charity_number: "",
    });
    expect(parsed.website).toBeNull();
    expect(parsed.size_band).toBeNull();
    expect(parsed.companies_house_number).toBeNull();
  });

  it("says what is missing, field by field", () => {
    expect(errorsFor({ name: "", address_line1: "", town: "", postcode: "", region: "" })).toEqual({
      name: "Enter your organisation's name",
      address_line1: "Enter the first line of the address",
      town: "Enter a town or city",
      postcode: "Enter a postcode",
      region: "Choose a region",
    });
  });

  it("treats answers that show as nothing as missing", () => {
    const invisible = "\u200b\u00a0\ufeff";
    expect(errorsFor({ ...good, name: invisible, address_line1: invisible, town: invisible })).toEqual({
      name: "Enter your organisation's name",
      address_line1: "Enter the first line of the address",
      town: "Enter a town or city",
    });
  });

  it("refuses a region that is not on the list", () => {
    expect(errorsFor({ ...good, region: "scotland" })).toEqual({ region: "Choose a region" });
  });

  it.each([
    ["1234567", "01234567"],
    ["01234567", "01234567"],
    ["sc123456", "SC123456"],
    [" 0123 4567 ", "01234567"],
  ])("tidies the Companies House number %j to %j", (typed, stored) => {
    expect(organisationSchema.parse({ ...good, companies_house_number: typed }).companies_house_number).toBe(stored);
  });

  it.each(["123456789", "ABC12345", "S1234567", "company"])("refuses the Companies House number %j", (typed) => {
    expect(errorsFor({ ...good, companies_house_number: typed })).toEqual({
      companies_house_number: "Enter a Companies House number, like 01234567 or SC123456",
    });
  });

  it.each([
    ["1234567", "1234567"],
    ["sc012345", "SC012345"],
    ["1234567-1", "1234567-1"],
    ["NIC100123", "NIC100123"],
  ])("accepts the charity number %j", (typed, stored) => {
    expect(organisationSchema.parse({ ...good, charity_number: typed }).charity_number).toBe(stored);
  });

  it("refuses a charity number that is not shaped like one", () => {
    expect(errorsFor({ ...good, charity_number: "charity" })).toEqual({
      charity_number: "Enter a registered charity number, like 1234567",
    });
  });

  it("accepts a size band from the list only", () => {
    expect(organisationSchema.parse({ ...good, size_band: "10-49" }).size_band).toBe("10-49");
    expect(Object.keys(errorsFor({ ...good, size_band: "huge" }))).toEqual(["size_band"]);
  });
});
