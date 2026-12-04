import { describe, expect, it } from "vitest";
import { formatDate, formatDateTime, todayInLondon } from "@/lib/format";

describe("dates", () => {
  it("writes a database date in words", () => {
    expect(formatDate("2027-01-18")).toBe("18 January 2027");
    expect(formatDate("2027-09-01")).toBe("1 September 2027");
  });

  it("copes with a missing or odd value", () => {
    expect(formatDate(null)).toBe("");
    expect(formatDate(undefined)).toBe("");
    expect(formatDate("soon")).toBe("soon");
    expect(formatDate("2027-13-01")).toBe("2027-13-01");
  });
});

describe("dates with times", () => {
  it("shows UK time in winter (the same as UTC)", () => {
    expect(formatDateTime("2027-01-18T14:05:00Z")).toBe("18 January 2027 at 14:05");
  });

  it("shows UK time in summer (an hour ahead of UTC)", () => {
    expect(formatDateTime("2027-07-01T13:05:00Z")).toBe("1 July 2027 at 14:05");
  });

  it("moves to the next day when UK time has passed midnight", () => {
    expect(formatDateTime("2027-06-30T23:30:00+00:00")).toBe("1 July 2027 at 00:30");
  });

  it("copes with a missing or broken value", () => {
    expect(formatDateTime(null)).toBe("");
    expect(formatDateTime("not a date")).toBe("");
  });
});

describe("today's date in the UK", () => {
  it("is the UK's date, not the server's", () => {
    expect(todayInLondon(new Date("2027-06-30T23:30:00Z"))).toBe("2027-07-01");
    expect(todayInLondon(new Date("2027-12-31T23:59:00Z"))).toBe("2027-12-31");
    expect(todayInLondon(new Date("2027-03-05T00:10:00Z"))).toBe("2027-03-05");
  });
});
