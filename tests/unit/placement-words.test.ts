import { describe, expect, it } from "vitest";
import { PLACEMENT_SOURCES, PLACEMENT_STATUS, PLACEMENT_TABS } from "@/lib/labels";
import {
  canQueryHours,
  HOURS_TO_CONFIRM,
  neverStarted,
  PLACEMENT_FILTERS,
  PLACEMENT_GROUP_KEYS,
  PLACEMENT_GROUPS,
  placementFilter,
  placementMoves,
  READY_TO_START,
  statusesUnder,
  type PlacementStatus,
} from "@/lib/placements/filters";
import {
  completePlacementLink,
  endPlacementLink,
  pausePlacementLink,
  placementLink,
  placementsLink,
  queryHoursLink,
  reportConcernLink,
} from "@/lib/placements/links";
import {
  HOURS_ALREADY_CONFIRMED,
  HOURS_CHANGED,
  HOURS_CONFIRMED,
  HOURS_QUERIED,
  HOURS_SOME_CHANGED,
  HOURS_SOME_FAILED,
  hoursNotice,
  PLACEMENT_NOTICES,
} from "@/lib/placements/notices";
import {
  completeBlocker,
  confirmedSentence,
  confirmedWindow,
  daysCount,
  formatHours,
  hoursCount,
  hoursOverDays,
  hoursProgress,
  hoursStillNeeded,
  NO_HOURS,
  noHoursYet,
  placementChangeMessage,
  reasonHeading,
  statusMeaning,
  totalHours,
  windowAround,
} from "@/lib/placements/words";

const EVERY_STATUS: PlacementStatus[] = [
  "awaiting_approval",
  "approved",
  "rejected",
  "cancelled",
  "in_progress",
  "paused",
  "complete",
  "ended_early",
];

describe("the tabs on the list of placements", () => {
  it("put every status under exactly one of the first four", () => {
    const grouped = PLACEMENT_GROUP_KEYS.flatMap((group) => [...PLACEMENT_GROUPS[group]]);
    expect([...grouped].sort()).toEqual([...EVERY_STATUS].sort());
    expect(new Set(grouped).size).toBe(grouped.length);
  });

  it("are in the order shown, each with a name", () => {
    expect(PLACEMENT_FILTERS.map((filter) => PLACEMENT_TABS[filter])).toEqual([
      "Current",
      "Waiting for the college",
      "Finished",
      "Not going ahead",
      "Approved, not started",
      "Hours to confirm",
    ]);
  });

  it("gather the statuses an employer thinks of together", () => {
    expect(statusesUnder("current")).toEqual(["approved", "in_progress", "paused"]);
    expect(statusesUnder("waiting")).toEqual(["awaiting_approval"]);
    expect(statusesUnder("finished")).toEqual(["complete", "ended_early"]);
    expect(statusesUnder("not-going-ahead")).toEqual(["rejected", "cancelled"]);
    expect(statusesUnder(READY_TO_START)).toEqual(["approved"]);
    // The hours tab cuts across every status.
    expect(statusesUnder(HOURS_TO_CONFIRM)).toBeNull();
  });

  it("open on current placements unless the address names another tab", () => {
    expect(placementFilter(undefined)).toBe("current");
    expect(placementFilter("finished")).toBe("finished");
    expect(placementFilter("ready-to-start")).toBe("ready-to-start");
    expect(placementFilter("hours-to-confirm")).toBe("hours-to-confirm");
    expect(placementFilter("in_progress")).toBe("current");
    expect(placementFilter("toString")).toBe("current");
    expect(placementFilter(["finished", "waiting"])).toBe("current");
  });
});

describe("what an employer can do to a placement", () => {
  it("follows the moves the database allows", () => {
    expect(placementMoves("approved")).toEqual({ start: true, pause: false, resume: false, complete: false, endEarly: true });
    expect(placementMoves("in_progress")).toEqual({ start: false, pause: true, resume: false, complete: true, endEarly: true });
    expect(placementMoves("paused")).toEqual({ start: false, pause: false, resume: true, complete: false, endEarly: true });
    expect(placementMoves("paused", "employer")).toEqual({ start: false, pause: false, resume: true, complete: false, endEarly: true });
  });

  it("leaves restarting to the college when the college paused the placement", () => {
    expect(placementMoves("paused", "college")).toEqual({ start: false, pause: false, resume: false, complete: false, endEarly: true });
  });

  it("is nothing while the college decides, or once the placement is over", () => {
    for (const status of ["awaiting_approval", "rejected", "cancelled", "complete", "ended_early"] as const) {
      expect(Object.values(placementMoves(status))).toEqual([false, false, false, false, false]);
    }
  });

  it("allows hours to be queried only while the student could still answer", () => {
    expect(EVERY_STATUS.filter(canQueryHours)).toEqual(["in_progress", "paused"]);
  });

  it("knows which placements never started", () => {
    expect(EVERY_STATUS.filter(neverStarted)).toEqual(["rejected", "cancelled"]);
  });
});

describe("addresses of the placement pages", () => {
  const id = "11111111-2222-4333-8444-555555555555";

  it("leaves the first tab and the first page out of the list's address", () => {
    expect(placementsLink()).toBe("/employer/placements");
    expect(placementsLink({ status: "current", page: 1 })).toBe("/employer/placements");
    expect(placementsLink({ status: "finished" })).toBe("/employer/placements?status=finished");
    expect(placementsLink({ status: "hours-to-confirm", page: 3 })).toBe("/employer/placements?status=hours-to-confirm&page=3");
    expect(placementsLink({ page: 2 })).toBe("/employer/placements?page=2");
  });

  it("builds a placement's address with what the page should show", () => {
    expect(placementLink(id)).toBe(`/employer/placements/${id}`);
    expect(placementLink(id, { notice: "placement-paused" })).toBe(`/employer/placements/${id}?notice=placement-paused`);
    expect(placementLink(id, { messages: "all", fragment: "messages" })).toBe(`/employer/placements/${id}?messages=all#messages`);
    expect(placementLink(id, { hours: "all", fragment: "hours" })).toBe(`/employer/placements/${id}?hours=all#hours`);
    expect(placementLink(id, { notice: "hours-confirmed", since: 1796340000000, until: 1796340000500, fragment: "hours" })).toBe(
      `/employer/placements/${id}?notice=hours-confirmed&since=1796340000000&until=1796340000500#hours`,
    );
  });

  it("builds the addresses of the pages that ask before changing something", () => {
    expect(pausePlacementLink(id)).toBe(`/employer/placements/${id}/pause`);
    expect(endPlacementLink(id)).toBe(`/employer/placements/${id}/end-early`);
    expect(completePlacementLink(id)).toBe(`/employer/placements/${id}/complete`);
    expect(queryHoursLink(id, "99999999-2222-4333-8444-555555555555")).toBe(
      `/employer/placements/${id}/hours/99999999-2222-4333-8444-555555555555/query`,
    );
    expect(reportConcernLink(id)).toBe(`/employer/placements/${id}/report`);
    expect(reportConcernLink(id, "99999999-2222-4333-8444-555555555555")).toBe(
      `/employer/placements/${id}/report?sent=99999999-2222-4333-8444-555555555555`,
    );
  });
});

describe("hours, written out", () => {
  it("drops noughts that say nothing", () => {
    expect(formatHours(7)).toBe("7");
    expect(formatHours(7.5)).toBe("7.5");
    expect(formatHours(6.25)).toBe("6.25");
    expect(formatHours(7.05)).toBe("7.05");
    expect(formatHours(0)).toBe("0");
    expect(formatHours(1250)).toBe("1,250");
    expect(formatHours(-3)).toBe("0");
  });

  it("says hour or hours, day or days", () => {
    expect(hoursCount(1)).toBe("1 hour");
    expect(hoursCount(0)).toBe("0 hours");
    expect(hoursCount(0.5)).toBe("0.5 hours");
    expect(hoursCount(7.5)).toBe("7.5 hours");
    expect(daysCount(1)).toBe("1 day");
    expect(daysCount(3)).toBe("3 days");
    expect(hoursOverDays(7, 1)).toBe("7 hours on 1 day");
    expect(hoursOverDays(14.5, 2)).toBe("14.5 hours over 2 days");
    expect(hoursProgress(21, 315)).toBe("21 of 315 hours confirmed");
    expect(hoursProgress(6.25, 14)).toBe("6.25 of 14 hours confirmed");
  });
});

describe("adding hours up", () => {
  it("keeps confirmed, waiting and queried hours apart", () => {
    expect(
      totalHours([
        { hours: 7, status: "confirmed" },
        { hours: 7.5, status: "confirmed" },
        { hours: 6.25, status: "submitted" },
        { hours: 4, status: "queried" },
        { hours: 3.5, status: "submitted" },
      ]),
    ).toEqual({ confirmed: 14.5, waiting: 9.75, queried: 4, confirmedDays: 2, waitingDays: 2, queriedDays: 1 });
  });

  it("gives noughts for a placement with no hours", () => {
    expect(totalHours([])).toEqual(NO_HOURS);
  });

  it("does not drift the way adding decimals can", () => {
    const tenths = Array.from({ length: 30 }, () => ({ hours: 0.1, status: "confirmed" as const }));
    expect(totalHours(tenths).confirmed).toBe(3);
    expect(totalHours([{ hours: 0.1, status: "confirmed" }, { hours: 0.2, status: "confirmed" }]).confirmed).toBe(0.3);
  });

  it("works out what is still needed, never less than nought", () => {
    expect(hoursStillNeeded(315, 21)).toBe(294);
    expect(hoursStillNeeded(14, 13.75)).toBe(0.25);
    expect(hoursStillNeeded(14, 14)).toBe(0);
    expect(hoursStillNeeded(14, 20)).toBe(0);
  });

  it("says why a placement cannot be marked as complete yet", () => {
    expect(completeBlocker(315, 21)).toBe("294 more hours need to be confirmed before this placement can be marked as complete.");
    expect(completeBlocker(14, 13)).toBe("1 more hour needs to be confirmed before this placement can be marked as complete.");
    expect(completeBlocker(14, 13.5)).toBe("0.5 more hours need to be confirmed before this placement can be marked as complete.");
    expect(completeBlocker(14, 14)).toBeNull();
    expect(completeBlocker(14, 15.5)).toBeNull();
  });

  it("has something to say when no hours are logged, whatever the status", () => {
    for (const status of EVERY_STATUS) expect(noHoursYet(status)).toMatch(/\.$/);
    expect(noHoursYet("approved")).toBe("The student can log hours once you confirm the placement has started.");
    expect(noHoursYet("in_progress")).toBe("The student has not logged any hours yet.");
    expect(noHoursYet("ended_early")).toBe("No hours were logged.");
  });
});

describe("what the page says after hours are confirmed", () => {
  it("names the one day", () => {
    expect(confirmedSentence([{ work_date: "2026-12-02", hours: 7 }])).toBe(
      "You confirmed 7 hours for 2 December 2026. The student has been told.",
    );
    expect(confirmedSentence([{ work_date: "2026-12-02", hours: 1 }])).toBe(
      "You confirmed 1 hour for 2 December 2026. The student has been told.",
    );
  });

  it("counts several days and adds their hours up", () => {
    expect(
      confirmedSentence([
        { work_date: "2026-11-30", hours: 6.25 },
        { work_date: "2026-12-01", hours: 7.5 },
        { work_date: "2026-12-02", hours: 7 },
      ]),
    ).toBe("You confirmed 3 days of hours, 20.75 hours in total. The student has been told.");
  });

  it("says the least that is true when it has nothing to go on", () => {
    expect(confirmedSentence([])).toBe("The hours have been confirmed. The student has been told.");
  });

  it("is chosen by the notice in the address and worded from the database", () => {
    const confirmed = [{ work_date: "2026-12-02", hours: 7 }];
    expect(hoursNotice(HOURS_CONFIRMED, confirmed)).toEqual({ done: "You confirmed 7 hours for 2 December 2026. The student has been told." });
    expect(hoursNotice(HOURS_CONFIRMED, null)).toEqual({ done: "The hours have been confirmed. The student has been told." });
    expect(hoursNotice(HOURS_SOME_CHANGED, confirmed)).toEqual({
      done: "You confirmed 7 hours for 2 December 2026. The student has been told.",
      problem: "Some days were not confirmed, because the student changed them after you opened this page. Check them below.",
    });
    expect(hoursNotice(HOURS_SOME_FAILED, confirmed)?.problem).toBe("Some days could not be confirmed. Try again.");
    expect(hoursNotice(HOURS_CHANGED, null)).toEqual({
      problem: "Those hours were not confirmed, because the student changed them after you opened this page. Check them below.",
    });
    expect(hoursNotice(HOURS_ALREADY_CONFIRMED, null)).toEqual({ done: "Those hours had already been confirmed." });
    expect(hoursNotice(HOURS_QUERIED, null)).toEqual({ done: "You have asked the student to check those hours. They have been told." });
  });

  it("shows nothing for a notice it does not know", () => {
    expect(hoursNotice(undefined, null)).toBeNull();
    expect(hoursNotice("placement-paused", null)).toBeNull();
    expect(hoursNotice("<b>anything</b>", null)).toBeNull();
    expect(hoursNotice(["hours-confirmed"], null)).toBeNull();
  });
});

describe("the stretch of time in the address after hours are confirmed", () => {
  it("is drawn round the moments the database recorded", () => {
    expect(windowAround(["2026-12-03T23:34:29.814816+00:00"])).toEqual({ since: 1796340869814, until: 1796340869815 });
    expect(
      windowAround(["2026-12-03T23:34:30.100000+00:00", "2026-12-03T23:34:29.814816+00:00", "2026-12-03T23:34:31.999999+00:00"]),
    ).toEqual({ since: 1796340869814, until: 1796340872000 });
  });

  it("is nothing when there is no moment to go on", () => {
    expect(windowAround([])).toBeNull();
    expect(windowAround([null, undefined, "not a time"])).toBeNull();
  });

  it("is read back from the address", () => {
    expect(confirmedWindow("1796340869814", "1796340872000")).toEqual({ since: 1796340869814, until: 1796340872000 });
    expect(confirmedWindow("1796340869814", "1796340869814")).toEqual({ since: 1796340869814, until: 1796340869814 });
  });

  it("is ignored when it is not one press of a button", () => {
    expect(confirmedWindow(undefined, undefined)).toBeNull();
    expect(confirmedWindow("1796340869814", undefined)).toBeNull();
    expect(confirmedWindow("yesterday", "today")).toBeNull();
    expect(confirmedWindow("0", "9999999999999")).toBeNull();
    expect(confirmedWindow("1796340872000", "1796340869814")).toBeNull();
    // More than ten minutes.
    expect(confirmedWindow("1796340869814", String(1796340869814 + 600_001))).toBeNull();
    expect(confirmedWindow(["1796340869814"], "1796340872000")).toBeNull();
    expect(confirmedWindow("1796340869814.5", "1796340872000")).toBeNull();
  });
});

describe("what each status means", () => {
  it("has a sentence for every status, however the placement came about", () => {
    for (const status of EVERY_STATUS) {
      expect(statusMeaning(status, "platform")).toMatch(/\.$/);
      expect(statusMeaning(status, "self_found")).toMatch(/\.$/);
    }
  });

  it("does not speak of an offer for a placement the student arranged", () => {
    expect(statusMeaning("awaiting_approval", "platform")).toContain("The student accepted your offer.");
    expect(statusMeaning("awaiting_approval", "self_found")).toBe(
      "The student added this placement themselves. Their college has to approve it before it can start. If you have not agreed this placement with the student, report a concern.",
    );
  });

  it("has a label for every status and a line for each way a placement comes about", () => {
    for (const status of EVERY_STATUS) expect(PLACEMENT_STATUS[status].label).not.toBe("");
    expect(PLACEMENT_SOURCES.platform).toBe("Through one of your listings");
    expect(PLACEMENT_SOURCES.self_found).toBe("Arranged by the student, not through a listing");
  });

  it("shows the reason only where the reason is about that status", () => {
    expect(reasonHeading("paused")).toBe("Reason for the pause");
    expect(reasonHeading("ended_early")).toBe("Reason it ended");
    // A placement that is in progress again still carries its old pause reason, and the
    // college's reason for saying no was written for the student.
    for (const status of ["awaiting_approval", "approved", "in_progress", "complete", "rejected", "cancelled"] as const) {
      expect(reasonHeading(status)).toBeNull();
    }
  });

  it("has a message for each change an employer can make", () => {
    for (const key of [
      "placement-started",
      "placement-paused",
      "placement-resumed",
      "placement-ended",
      "placement-not-going-ahead",
      "placement-complete",
    ]) {
      expect(PLACEMENT_NOTICES[key]).toMatch(/The student and their college have been told\.$/);
    }
  });
});

describe("the database refusing to change a placement", () => {
  it("is put into the site's own words for statuses", () => {
    expect(placementChangeMessage("You cannot move this placement from paused to complete.")).toBe(
      'That cannot be done because this placement\'s status is now "Paused".',
    );
    expect(placementChangeMessage("You cannot move this placement from ended_early to in_progress.")).toBe(
      'That cannot be done because this placement\'s status is now "Ended early".',
    );
    expect(placementChangeMessage("You cannot move this placement from awaiting_approval to in_progress.")).toBe(
      'That cannot be done because this placement\'s status is now "Waiting for the college".',
    );
  });

  it("loses the noughts from the hours it quotes", () => {
    expect(
      placementChangeMessage("Only 7.00 of 14 hours are confirmed, so this placement cannot be marked complete yet."),
    ).toBe("Only 7 of 14 hours are confirmed, so this placement cannot be marked as complete yet.");
    expect(
      placementChangeMessage("Only 13.50 of 315 hours are confirmed, so this placement cannot be marked complete yet."),
    ).toBe("Only 13.5 of 315 hours are confirmed, so this placement cannot be marked as complete yet.");
    expect(placementChangeMessage("Only 0 of 14 hours are confirmed, so this placement cannot be marked complete yet.")).toBe(
      "Only 0 of 14 hours are confirmed, so this placement cannot be marked as complete yet.",
    );
  });

  it("passes any other message on as it is", () => {
    expect(placementChangeMessage("Give a reason.")).toBe("Give a reason.");
    expect(placementChangeMessage("Placement not found.")).toBe("Placement not found.");
    expect(placementChangeMessage("You cannot move this placement from somewhere to nowhere.")).toBe(
      "You cannot move this placement from somewhere to nowhere.",
    );
  });
});
