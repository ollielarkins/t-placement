import { describe, expect, it } from "vitest";
import {
  databaseToday,
  descriptionLength,
  liveListingErrors,
  publishChecks,
  readyToPublish,
  type PublishFields,
} from "@/lib/listings/publish";

const TODAY = "2026-12-03";

const ready: PublishFields = {
  description: "Work alongside our maintenance engineers on panel wiring and testing.",
  route_id: 9,
  postcode: "MK40 1AB",
  start_date: "2027-01-18",
  closing_date: "2026-12-11",
};

const todo = (listing: PublishFields, status: Parameters<typeof publishChecks>[1] = "verified") =>
  publishChecks(listing, status, TODAY)
    .filter((check) => !check.done)
    .map((check) => check.key);

describe("what a listing needs before it can be published", () => {
  it("is ready when everything is there and the organisation is verified", () => {
    const checks = publishChecks(ready, "verified", TODAY);
    expect(checks.map((check) => check.key)).toEqual(["organisation", "description", "route", "postcode", "start_date", "closing_date"]);
    expect(readyToPublish(checks)).toBe(true);
  });

  it("lists everything a bare draft still needs", () => {
    const bare = { description: "", route_id: null, postcode: null, start_date: null, closing_date: null };
    expect(todo(bare)).toEqual(["description", "route", "postcode", "start_date"]);
    expect(readyToPublish(publishChecks(bare, "verified", TODAY))).toBe(false);
  });

  it.each([
    ["pending", "We have not verified your organisation yet."],
    ["rejected", "We could not verify your organisation."],
    ["suspended", "Your organisation is suspended."],
  ] as const)("is not ready while the organisation is %s, and says why", (status, detail) => {
    const checks = publishChecks(ready, status, TODAY);
    expect(readyToPublish(checks)).toBe(false);
    expect(checks.find((check) => check.key === "organisation")).toMatchObject({ done: false, detail });
  });

  it("measures the description as the database does: 50 characters, not counting the ends", () => {
    expect(todo({ ...ready, description: "x".repeat(50) })).toEqual([]);
    expect(todo({ ...ready, description: "x".repeat(49) })).toEqual(["description"]);
    expect(todo({ ...ready, description: `  \n${"x".repeat(49)}\t\r\n ` })).toEqual(["description"]);
    expect(todo({ ...ready, description: "🔧".repeat(50) })).toEqual([]);
    expect(descriptionLength("  two words \n")).toBe(9);
    // Nothing a person could read, however long: the database counts it as no description.
    expect(todo({ ...ready, description: "\u200b".repeat(60) })).toEqual(["description"]);
    expect(descriptionLength("\u200b".repeat(60))).toBe(0);
  });

  it("says how far the description has got", () => {
    const detailFor = (description: string) =>
      publishChecks({ ...ready, description }, "verified", TODAY).find((check) => check.key === "description")?.detail;
    expect(detailFor("")).toBe("There is no description yet.");
    expect(detailFor("   ")).toBe("There is no description yet.");
    expect(detailFor("Too short.")).toBe("The description has 10 so far.");
  });

  it("treats a postcode of spaces as no postcode", () => {
    expect(todo({ ...ready, postcode: "   " })).toEqual(["postcode"]);
    expect(todo({ ...ready, postcode: "\u200b\u00a0" })).toEqual(["postcode"]);
  });

  it("allows no closing date, or one that is today or later, but not one that has passed", () => {
    expect(todo({ ...ready, closing_date: null })).toEqual([]);
    expect(todo({ ...ready, closing_date: TODAY })).toEqual([]);
    expect(todo({ ...ready, closing_date: "2026-12-02" })).toEqual(["closing_date"]);
    expect(publishChecks({ ...ready, closing_date: "2026-12-02" }, "verified", TODAY).at(-1)?.detail).toBe(
      "The closing date, 2 December 2026, has passed. Change it or remove it.",
    );
  });
});

describe("saving a listing that is live", () => {
  it("accepts a complete listing", () => {
    expect(liveListingErrors(ready, ready.closing_date, TODAY)).toEqual({});
  });

  it("names each thing that has been taken out", () => {
    expect(
      liveListingErrors({ description: "Too short.", route_id: null, postcode: " ", start_date: null, closing_date: null }, null, TODAY),
    ).toEqual({
      description: "A live listing needs a description of at least 50 characters",
      route_id: "A live listing needs a route",
      postcode: "A live listing needs a postcode",
      start_date: "A live listing needs a start date",
    });
  });

  it("refuses a closing date moved into the past, but leaves alone one that passed on its own", () => {
    const passed = { ...ready, closing_date: "2026-11-30" };
    expect(liveListingErrors(passed, "2026-12-11", TODAY)).toEqual({
      closing_date: "Enter a closing date that has not passed, or leave it empty",
    });
    expect(liveListingErrors(passed, null, TODAY)).toEqual({
      closing_date: "Enter a closing date that has not passed, or leave it empty",
    });
    expect(liveListingErrors(passed, "2026-11-30", TODAY)).toEqual({});
  });
});

describe("the database's idea of today", () => {
  it("is the date in UTC, which is a day behind the UK just after midnight in summer", () => {
    expect(databaseToday(new Date("2026-12-03T23:59:59Z"))).toBe("2026-12-03");
    // 00:30 on 2 July in the UK is still 1 July in UTC.
    expect(databaseToday(new Date("2027-07-01T23:30:00Z"))).toBe("2027-07-01");
  });
});
