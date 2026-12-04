import { describe, expect, it } from "vitest";
import { APPLICATION_STATUSES, applicationFilter } from "@/lib/applications/filters";
import { notSuccessfulSchema } from "@/lib/applications/form";
import { applicationLink, applicationsLink, notSuccessfulLink, offerLink } from "@/lib/applications/links";
import { APPLICATION_NOTICES } from "@/lib/applications/notices";
import { dayOf, statusChangeMessage, statusMeaning, studentName } from "@/lib/applications/words";
import { APPLICATION_STATUS } from "@/lib/labels";
import { placementLink } from "@/lib/placements/links";

describe("a student's name", () => {
  it("is shown as given, tidied", () => {
    expect(studentName("Alex Student")).toBe("Alex Student");
    expect(studentName("  Alex Student ")).toBe("Alex Student");
  });

  it("is never blank", () => {
    expect(studentName(null)).toBe("Name not given");
    expect(studentName(undefined)).toBe("Name not given");
    expect(studentName("")).toBe("Name not given");
    expect(studentName("   ")).toBe("Name not given");
  });
});

describe("the day something happened", () => {
  it("is the day in the UK, not in UTC", () => {
    expect(dayOf("2026-12-03T19:33:00Z")).toBe("3 December 2026");
    // Half past midnight on 2 July in the UK is still 1 July in UTC.
    expect(dayOf("2027-07-01T23:30:00Z")).toBe("2 July 2027");
    expect(dayOf(null)).toBe("");
  });
});

describe("what each status means", () => {
  it("has a sentence for every status", () => {
    for (const status of APPLICATION_STATUSES) {
      expect(statusMeaning(status)).toMatch(/\.$/);
    }
    expect(statusMeaning("offered")).toBe("You have made an offer. Waiting for the student to accept.");
    expect(statusMeaning("withdrawn")).toBe("The student withdrew this application.");
  });

  it("says why an application was withdrawn when its placement did not go ahead", () => {
    expect(statusMeaning("withdrawn", "rejected")).toBe(
      "The student accepted your offer, but their college did not approve the placement.",
    );
    expect(statusMeaning("withdrawn", "cancelled")).toBe(
      "The student accepted your offer, then cancelled the placement before their college approved it.",
    );
    expect(statusMeaning("accepted", "in_progress")).toBe("The student has accepted your offer.");
  });

  it("has a label and a tab for every status", () => {
    expect(APPLICATION_STATUSES.map((status) => APPLICATION_STATUS[status].label)).toEqual([
      "New",
      "Shortlisted",
      "Offer made",
      "Offer accepted",
      "Not successful",
      "Withdrawn",
    ]);
  });
});

describe("the database refusing to move an application", () => {
  it("is put into the site's own words for statuses", () => {
    expect(statusChangeMessage("An application cannot go from withdrawn to shortlisted.")).toBe(
      'That cannot be done because this application\'s status is now "Withdrawn".',
    );
    expect(statusChangeMessage("An application cannot go from rejected to offered.")).toBe(
      'That cannot be done because this application\'s status is now "Not successful".',
    );
    expect(statusChangeMessage("An application cannot go from accepted to rejected.")).toBe(
      'That cannot be done because this application\'s status is now "Offer accepted".',
    );
    expect(statusChangeMessage("An application cannot go from offered to offered.")).toBe(
      'That cannot be done because this application\'s status is now "Offer made".',
    );
  });

  it("passes any other message on unchanged", () => {
    expect(statusChangeMessage("Give the student a reason.")).toBe("Give the student a reason.");
    expect(statusChangeMessage("Only the employer can do that.")).toBe("Only the employer can do that.");
    expect(statusChangeMessage("An application cannot go from somewhere to nowhere.")).toBe(
      "An application cannot go from somewhere to nowhere.",
    );
  });
});

describe("the tab asked for in the address", () => {
  it("opens on new applications unless a real tab is named", () => {
    expect(applicationFilter(undefined)).toBe("applied");
    expect(applicationFilter("nonsense")).toBe("applied");
    expect(applicationFilter(["all", "offered"])).toBe("applied");
    expect(applicationFilter("all")).toBe("all");
    expect(applicationFilter("offered")).toBe("offered");
    expect(applicationFilter("withdrawn")).toBe("withdrawn");
  });
});

describe("addresses of the application pages", () => {
  it("leaves the usual tab and the first page out of the list's address", () => {
    expect(applicationsLink()).toBe("/employer/applications");
    expect(applicationsLink({ status: "applied", page: 1 })).toBe("/employer/applications");
    expect(applicationsLink({ status: "all" })).toBe("/employer/applications?status=all");
    expect(applicationsLink({ status: "offered", listing: "abc", page: 2 })).toBe(
      "/employer/applications?status=offered&listing=abc&page=2",
    );
    expect(applicationsLink({ listing: "abc" })).toBe("/employer/applications?listing=abc");
  });

  it("names one application, with a notice, every message or a place on the page", () => {
    expect(applicationLink("abc")).toBe("/employer/applications/abc");
    expect(applicationLink("abc", { notice: "offer-made" })).toBe("/employer/applications/abc?notice=offer-made");
    expect(applicationLink("abc", { messages: "all", fragment: "messages" })).toBe("/employer/applications/abc?messages=all#messages");
    expect(applicationLink("abc", { notice: "message-sent", fragment: "new-message" })).toBe(
      "/employer/applications/abc?notice=message-sent#new-message",
    );
    expect(offerLink("abc")).toBe("/employer/applications/abc/offer");
    expect(notSuccessfulLink("abc")).toBe("/employer/applications/abc/not-successful");
  });

  it("names one placement the same way", () => {
    expect(placementLink("abc")).toBe("/employer/placements/abc");
    expect(placementLink("abc", { notice: "message-sent", fragment: "new-message" })).toBe(
      "/employer/placements/abc?notice=message-sent#new-message",
    );
  });

  it("has a message for every notice an action sends", () => {
    for (const key of ["application-shortlisted", "offer-made", "application-not-successful", "offer-withdrawn"]) {
      expect(APPLICATION_NOTICES[key]).toMatch(/\.$/);
    }
  });
});

describe("the reason an application was not successful", () => {
  const errorFor = (reason: string | undefined) => {
    const result = notSuccessfulSchema.safeParse(reason === undefined ? {} : { reason });
    return result.success ? null : result.error.issues[0]?.message;
  };

  it("is needed", () => {
    expect(errorFor(undefined)).toBe("Give the student a reason");
    expect(errorFor("")).toBe("Give the student a reason");
    expect(errorFor("\u200b\u00a0")).toBe("Give the student a reason");
  });

  it("can be up to 1,000 characters, counting a line break as one", () => {
    expect(errorFor("x".repeat(1000))).toBeNull();
    expect(errorFor(`${"x".repeat(499)}\r\n${"x".repeat(500)}`)).toBeNull();
    expect(errorFor("x".repeat(1001))).toBe("Write a shorter reason, 1,000 characters or fewer");
  });

  it("is kept as written, with plain line breaks", () => {
    expect(notSuccessfulSchema.parse({ reason: "Thank you for applying.\r\nWe needed more experience." })).toEqual({
      reason: "Thank you for applying.\nWe needed more experience.",
    });
  });
});
