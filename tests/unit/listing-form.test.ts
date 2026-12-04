import { describe, expect, it } from "vitest";
import {
  characters,
  listingFormValues,
  listingRow,
  listingSchema,
  newListingValues,
  parseDate,
  parseSubjects,
  plainNewlines,
} from "@/lib/listings/form";

const errorsFor = (answers: Record<string, string>) => {
  const result = listingSchema.safeParse(answers);
  return result.success ? {} : Object.fromEntries(result.error.issues.map((issue) => [String(issue.path[0]), issue.message]));
};

const full = {
  title: "Electrical engineering placement",
  description: "Work alongside our maintenance engineers on panel wiring, testing and fault finding.",
  route_id: "9",
  subjects: "Design and development for engineering and manufacturing\nMaintenance, installation and repair",
  remote_mode: "hybrid",
  address_line1: "1 Test Street",
  town: "Bedford",
  postcode: "mk401ab",
  region: "east_of_england",
  places: "2",
  hours_total: "320",
  start_date: "2027-01-18",
  end_date: "2027-04-30",
  pattern: "day_release",
  closing_date: "2026-12-11",
};

describe("the listing questions", () => {
  it("needs nothing but a title to save a draft, and fills in the usual numbers", () => {
    expect(listingSchema.parse({ title: "Electrical engineering placement" })).toEqual({
      title: "Electrical engineering placement",
      description: "",
      route_id: null,
      subjects: [],
      remote_mode: "on_site",
      address_line1: null,
      town: null,
      postcode: null,
      region: null,
      places: 1,
      hours_total: 315,
      start_date: null,
      end_date: null,
      pattern: null,
      closing_date: null,
    });
  });

  it("treats empty boxes the same as missing ones", () => {
    const empty = Object.fromEntries(Object.keys(full).map((name) => [name, ""]));
    expect(listingSchema.parse({ ...empty, title: "Lab placement" })).toEqual(listingSchema.parse({ title: "Lab placement" }));
  });

  it("reads a full form into what the database stores", () => {
    expect(listingSchema.parse(full)).toEqual({
      title: "Electrical engineering placement",
      description: full.description,
      route_id: 9,
      subjects: ["Design and development for engineering and manufacturing", "Maintenance, installation and repair"],
      remote_mode: "hybrid",
      address_line1: "1 Test Street",
      town: "Bedford",
      postcode: "MK40 1AB",
      region: "east_of_england",
      places: 2,
      hours_total: 320,
      start_date: "2027-01-18",
      end_date: "2027-04-30",
      pattern: "day_release",
      closing_date: "2026-12-11",
    });
  });

  it.each([
    [undefined, "Enter a title for the listing"],
    ["", "Enter a title for the listing"],
    ["\u200b\u200b\u200b\u200b", "Enter a title for the listing"],
    ["El", "Enter a longer title, at least 3 characters"],
    ["x".repeat(151), "Enter a shorter title, 150 characters or fewer"],
  ])("refuses the title %j", (title, message) => {
    expect(errorsFor(title === undefined ? {} : { title })).toEqual({ title: message });
  });

  it("counts a title's length the way the database does", () => {
    // Three emoji are three characters to Postgres, though six to JavaScript's .length.
    expect(errorsFor({ title: "🔧🔧🔧" })).toEqual({});
    expect(errorsFor({ title: "🔧".repeat(150) })).toEqual({});
    expect(errorsFor({ title: "🔧".repeat(151) })).toEqual({ title: "Enter a shorter title, 150 characters or fewer" });
  });

  it("gives every wrong answer its own message", () => {
    expect(
      errorsFor({
        title: "Lab placement",
        description: "x".repeat(10_001),
        route_id: "nine",
        remote_mode: "at home",
        postcode: "not a postcode",
        region: "scotland",
        places: "0",
        hours_total: "lots",
        start_date: "next spring",
        end_date: "31/02/2027",
        pattern: "sometimes",
        closing_date: "2027-13-01",
      }),
    ).toEqual({
      description: "Write a shorter description, 10,000 characters or fewer",
      route_id: "Choose a route from the list",
      remote_mode: "Choose where the student will work",
      postcode: "Enter a full UK postcode, like SG18 8RH",
      region: "Choose a region from the list",
      places: "Enter how many places there are, from 1 to 100",
      hours_total: "Enter the total hours, from 1 to 2,000",
      start_date: "Enter a start date, like 18/01/2027",
      end_date: "Enter an end date, like 30/04/2027",
      pattern: "Choose a pattern from the list",
      closing_date: "Enter a closing date, like 11/12/2026",
    });
  });

  it.each([
    ["1", 1],
    ["100", 100],
    ["007", 7],
  ])("accepts %j places", (places, expected) => {
    expect(listingSchema.parse({ title: "Lab placement", places }).places).toBe(expected);
  });

  it.each(["0", "101", "-1", "2.5", "two", "1e2", "1234567"])("refuses %j places", (places) => {
    expect(errorsFor({ title: "Lab placement", places })).toEqual({ places: "Enter how many places there are, from 1 to 100" });
  });

  it("accepts hours written with a comma, up to 2,000", () => {
    expect(listingSchema.parse({ title: "Lab placement", hours_total: "1,500" }).hours_total).toBe(1500);
    expect(listingSchema.parse({ title: "Lab placement", hours_total: "2000" }).hours_total).toBe(2000);
    expect(errorsFor({ title: "Lab placement", hours_total: "2001" })).toEqual({
      hours_total: "Enter the total hours, from 1 to 2,000",
    });
  });

  it("refuses an end date before the start date, and accepts the same day", () => {
    expect(errorsFor({ title: "Lab placement", start_date: "2027-01-18", end_date: "2027-01-17" })).toEqual({
      end_date: "Enter an end date that is the same as or after the start date",
    });
    expect(errorsFor({ title: "Lab placement", start_date: "2027-01-18", end_date: "2027-01-18" })).toEqual({});
    // An end date alone is allowed in a draft.
    expect(errorsFor({ title: "Lab placement", end_date: "2027-01-17" })).toEqual({});
  });

  it("limits how many subjects there are and how long each is", () => {
    const twenty = Array.from({ length: 20 }, (_, index) => `Subject ${index + 1}`).join("\n");
    expect(listingSchema.parse({ title: "Lab placement", subjects: twenty }).subjects).toHaveLength(20);
    expect(errorsFor({ title: "Lab placement", subjects: `${twenty}\nSubject 21` })).toEqual({
      subjects: "List 20 subjects or fewer",
    });
    expect(errorsFor({ title: "Lab placement", subjects: "x".repeat(151) })).toEqual({
      subjects: "Keep each subject to 150 characters or fewer, one subject per line",
    });
  });

  it("never lets a status in: the form cannot say what state a listing is in", () => {
    const parsed = listingSchema.parse({ title: "Lab placement", status: "live", employer_id: "someone else", id: "another listing" });
    expect(Object.keys(parsed)).not.toContain("status");
    expect(Object.keys(parsed)).not.toContain("employer_id");
    expect(Object.keys(parsed)).not.toContain("id");
    expect(Object.keys(listingRow(parsed, null))).not.toContain("status");
  });
});

describe("dates typed into the form", () => {
  it.each([
    ["2027-01-18", "2027-01-18"],
    ["2027-1-8", "2027-01-08"],
    ["18/01/2027", "2027-01-18"],
    ["8/1/2027", "2027-01-08"],
    ["18.01.2027", "2027-01-18"],
    ["29/02/2028", "2028-02-29"],
  ])("reads %j", (typed, expected) => {
    expect(parseDate(typed)).toBe(expected);
  });

  it.each(["", "tomorrow", "31/02/2027", "29/02/2027", "2027-13-01", "2027-00-10", "00/01/2027", "18/01/27", "18/01/1999", "18/01/2101", "2027-01-18T10:00"])(
    "refuses %j",
    (typed) => {
      expect(parseDate(typed)).toBeNull();
    },
  );
});

describe("the subjects box", () => {
  it("takes one subject per line, tidied, without blanks or repeats", () => {
    expect(parseSubjects("  Digital production,  design and development \r\n\r\nDigital support services\ndigital support SERVICES\n")).toEqual([
      "Digital production, design and development",
      "Digital support services",
    ]);
    expect(parseSubjects("")).toEqual([]);
  });
});

describe("line breaks from a text box", () => {
  it("counts and stores each line break as one character", () => {
    expect(plainNewlines("one\r\ntwo\rthree\nfour")).toBe("one\ntwo\nthree\nfour");
    expect(listingSchema.parse({ title: "Lab placement", description: "First line.\r\n\r\nSecond line." }).description).toBe(
      "First line.\n\nSecond line.",
    );
    // 9,998 letters and two line breaks is 10,000 characters, not 10,002.
    const description = `${"x".repeat(4999)}\r\n${"x".repeat(4999)}\r\n`;
    expect(errorsFor({ title: "Lab placement", description })).toEqual({});
  });
});

describe("counting characters", () => {
  it("counts what a person would call a character", () => {
    expect(characters("abc")).toBe(3);
    expect(characters("🔧")).toBe(1);
    expect(characters("")).toBe(0);
  });
});

describe("what the form starts with", () => {
  it("starts a new listing from the organisation's address and the usual numbers", () => {
    expect(
      newListingValues({ address_line1: "1 Test Street", town: "Bedford", postcode: "MK40 1AB", region: "east_of_england" }),
    ).toEqual({
      remote_mode: "on_site",
      address_line1: "1 Test Street",
      town: "Bedford",
      postcode: "MK40 1AB",
      region: "east_of_england",
      places: "1",
      hours_total: "315",
    });
    expect(newListingValues(null)).toMatchObject({ address_line1: "", postcode: "", places: "1", hours_total: "315" });
  });

  it("shows a saved listing as it was saved, so saving without changes changes nothing", () => {
    const saved = listingSchema.parse(full);
    const values = listingFormValues(saved);
    expect(values).toMatchObject({ route_id: "9", places: "2", postcode: "MK40 1AB", subjects: full.subjects });
    expect(listingSchema.parse(values)).toEqual(saved);

    const bare = listingSchema.parse({ title: "Lab placement" });
    expect(listingSchema.parse(listingFormValues(bare))).toEqual(bare);
  });

  it("adds where the postcode is to what is saved, or nothing when it is not known", () => {
    const answers = listingSchema.parse(full);
    expect(listingRow(answers, { latitude: 52.13, longitude: -0.46 })).toEqual({ ...answers, latitude: 52.13, longitude: -0.46 });
    expect(listingRow(answers, null)).toEqual({ ...answers, latitude: null, longitude: null });
  });
});
