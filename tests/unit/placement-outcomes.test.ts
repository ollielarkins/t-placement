import { describe, expect, it } from "vitest";
import {
  HOURS_ALREADY_CONFIRMED,
  HOURS_CHANGED,
  HOURS_CONFIRMED,
  HOURS_QUERIED,
  HOURS_SOME_CHANGED,
  HOURS_SOME_FAILED,
  hoursOutcome,
  namesConfirmedDays,
} from "@/lib/placements/notices";
import { CALL_999, confirmAllLabel, statusNowMessage, whoCanReadReport, whoIsToldOfReport } from "@/lib/placements/words";

const day = { work_date: "2026-12-02", hours: 7 };
const other = { work_date: "2026-12-03", hours: 6.5 };

describe("what the page says after hours are confirmed, once the database has been asked", () => {
  it("names what was confirmed when the database bears it out", () => {
    expect(hoursOutcome(HOURS_CONFIRMED, true, [day])).toEqual({
      done: "You confirmed 7 hours for 2 December 2026. The student has been told.",
    });
    expect(hoursOutcome(HOURS_CONFIRMED, true, [day, other])).toEqual({
      done: "You confirmed 2 days of hours, 13.5 hours in total. The student has been told.",
    });
  });

  it("says nothing when the address names no time", () => {
    expect(hoursOutcome(HOURS_CONFIRMED, false, null)).toBeNull();
  });

  it("says nothing when this person confirmed nothing in that time", () => {
    expect(hoursOutcome(HOURS_CONFIRMED, true, [])).toBeNull();
  });

  it("says the least that is true when the time holds more days than it can list", () => {
    expect(hoursOutcome(HOURS_CONFIRMED, true, null)).toEqual({ done: "The hours have been confirmed. The student has been told." });
  });

  it("keeps only the warning when nothing was confirmed after all", () => {
    const changed = "Some days were not confirmed, because the student changed them after you opened this page. Check them below.";
    expect(hoursOutcome(HOURS_SOME_CHANGED, true, [day])).toEqual({
      done: "You confirmed 7 hours for 2 December 2026. The student has been told.",
      problem: changed,
    });
    expect(hoursOutcome(HOURS_SOME_CHANGED, true, [])).toEqual({ problem: changed });
    expect(hoursOutcome(HOURS_SOME_CHANGED, false, null)).toEqual({ problem: changed });
    expect(hoursOutcome(HOURS_SOME_FAILED, false, null)).toEqual({ problem: "Some days could not be confirmed. Try again." });
  });

  it("leaves the messages that name no days as they are", () => {
    expect(hoursOutcome(HOURS_QUERIED, false, null)).toEqual({
      done: "You have asked the student to check those hours. They have been told.",
    });
    expect(hoursOutcome(HOURS_ALREADY_CONFIRMED, false, null)).toEqual({ done: "Those hours had already been confirmed." });
    expect(hoursOutcome(HOURS_CHANGED, false, null)).toEqual({
      problem: "Those hours were not confirmed, because the student changed them after you opened this page. Check them below.",
    });
  });

  it("shows nothing for a notice it does not know", () => {
    expect(hoursOutcome("placement-started", true, [day])).toBeNull();
    expect(hoursOutcome(undefined, true, [day])).toBeNull();
    expect(hoursOutcome([HOURS_CONFIRMED, HOURS_CONFIRMED], true, [day])).toBeNull();
  });

  it("knows which messages say 'You confirmed'", () => {
    expect([HOURS_CONFIRMED, HOURS_SOME_CHANGED, HOURS_SOME_FAILED].every(namesConfirmedDays)).toBe(true);
    expect([HOURS_CHANGED, HOURS_ALREADY_CONFIRMED, HOURS_QUERIED, "", undefined].some(namesConfirmedDays)).toBe(false);
  });
});

describe("the button that confirms several days at once", () => {
  it("says how many days and hours it will confirm", () => {
    expect(confirmAllLabel(3, 20.75, 3)).toBe("Confirm all 3 days (20.75 hours)");
    expect(confirmAllLabel(2, 14, 2)).toBe("Confirm all 2 days (14 hours)");
  });

  it("does not say 'all' when more days are waiting than are listed", () => {
    expect(confirmAllLabel(25, 175, 27)).toBe("Confirm these 25 days (175 hours)");
  });
});

describe("reporting a concern", () => {
  it("always says what to do in an emergency, in the same words", () => {
    expect(CALL_999).toBe("If someone is in immediate danger, call 999.");
  });

  it("says who will be told before the report is sent", () => {
    expect(whoIsToldOfReport("Bedford Test College")).toBe(
      "Your report goes to T-Placement and to the student's college, Bedford Test College.",
    );
    expect(whoIsToldOfReport(null)).toBe(
      "Your report goes to T-Placement. The student's college will not be told, because it has not confirmed this student yet.",
    );
  });

  it("says who else can read it once it is sent", () => {
    expect(whoCanReadReport("Bedford Test College")).toBe("The student's college, Bedford Test College, can read it too.");
    expect(whoCanReadReport(null)).toBe("The student's college cannot read it, because it has not confirmed this student yet.");
  });
});

describe("a button pressed after the placement moved on", () => {
  it("is refused in the site's own words for the status", () => {
    expect(statusNowMessage("paused")).toBe(`That cannot be done because this placement's status is now "Paused".`);
    expect(statusNowMessage("ended_early")).toBe(`That cannot be done because this placement's status is now "Ended early".`);
    expect(statusNowMessage("awaiting_approval")).toBe(
      `That cannot be done because this placement's status is now "Waiting for the college".`,
    );
  });
});
