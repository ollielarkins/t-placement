import { describe, expect, it } from "vitest";
import {
  countHint,
  countLabel,
  countLink,
  firstSteps,
  isNew,
  notVerified,
  WAITING_FOR_YOU,
  waitingForYou,
  WHERE_THINGS_STAND,
  type CountKey,
  type Progress,
} from "@/lib/dashboard/words";

const ALL: CountKey[] = [...WAITING_FOR_YOU, ...WHERE_THINGS_STAND];

describe("the numbers on the dashboard", () => {
  it("come in two groups: what is waiting for the employer, then where the rest stands", () => {
    expect(WAITING_FOR_YOU).toEqual(["newApplications", "readyToStart", "hoursToConfirm"]);
    expect(WHERE_THINGS_STAND).toEqual(["offersOut", "liveListings"]);
  });

  it("read properly after one, after several and after nought", () => {
    expect(countLabel("newApplications", 1)).toBe("new application");
    expect(countLabel("newApplications", 2)).toBe("new applications");
    expect(countLabel("newApplications", 0)).toBe("new applications");
    expect(countLabel("readyToStart", 1)).toBe("placement ready to start");
    expect(countLabel("readyToStart", 3)).toBe("placements ready to start");
    expect(countLabel("hoursToConfirm", 1)).toBe("placement with hours to confirm");
    expect(countLabel("hoursToConfirm", 0)).toBe("placements with hours to confirm");
    expect(countLabel("offersOut", 1)).toBe("offer waiting for the student");
    expect(countLabel("offersOut", 4)).toBe("offers waiting for students");
    expect(countLabel("liveListings", 1)).toBe("live listing");
    expect(countLabel("liveListings", 12)).toBe("live listings");
  });

  it("each lead to the tab that shows what was counted", () => {
    expect(countLink("newApplications")).toBe("/employer/applications");
    expect(countLink("offersOut")).toBe("/employer/applications?status=offered");
    expect(countLink("readyToStart")).toBe("/employer/placements?status=ready-to-start");
    expect(countLink("hoursToConfirm")).toBe("/employer/placements?status=hours-to-confirm");
    expect(countLink("liveListings")).toBe("/employer/listings?status=live");
  });

  it("each say what is being counted, in a full sentence", () => {
    for (const key of ALL) {
      for (const verified of [true, false]) {
        expect(countHint(key, verified)).toMatch(/^[A-Z].*\.$/);
        expect(countHint(key, verified)).not.toContain("!");
      }
    }
  });

  it("do not say students can see listings while the organisation is not verified", () => {
    expect(countHint("liveListings", true)).toBe("Listings you have published.");
    expect(countHint("liveListings", false)).toBe("Published, but students cannot see them until your organisation is verified.");
  });

  it("add up what is waiting for the employer, leaving out what is waiting for others", () => {
    expect(waitingForYou({ newApplications: 2, readyToStart: 1, hoursToConfirm: 3, offersOut: 10, liveListings: 20 })).toBe(6);
    expect(waitingForYou({ newApplications: 0, readyToStart: 0, hoursToConfirm: 0, offersOut: 10, liveListings: 20 })).toBe(0);
  });
});

describe("an organisation that is not verified", () => {
  it("is told nothing of the kind once it is verified", () => {
    expect(notVerified("verified")).toBeNull();
  });

  it("is told what waiting to be verified means, and where to finish the checks", () => {
    expect(notVerified("pending")).toEqual({
      title: "Finish your organisation's checks",
      meaning:
        "We check every employer before students can see their listings. Until your organisation is verified, students cannot see your listings and you cannot publish one. You can still write listings and save them as drafts.",
      link: { href: "/employer/organisation/verification", label: "See what we need from you" },
    });
  });

  it("is told we are checking, and that nothing more is needed, once it has given us everything", () => {
    expect(notVerified("pending", true)).toEqual({
      title: "We are checking your organisation",
      meaning:
        "You have given us everything we need. There is nothing more for you to do: we will check it and send you a notification. Until your organisation is verified, students cannot see your listings and you cannot publish one. You can still write listings and save them as drafts.",
      link: { href: "/employer/organisation/verification", label: "See your checks and documents" },
    });
  });

  it("is told the same whatever it has given us once it is not waiting any more", () => {
    expect(notVerified("verified", true)).toBeNull();
    expect(notVerified("rejected", true)).toEqual(notVerified("rejected"));
    expect(notVerified("suspended", true)).toEqual(notVerified("suspended"));
  });

  it("is told what it means when we could not verify it, or have suspended it", () => {
    expect(notVerified("rejected")).toMatchObject({
      title: "We could not verify your organisation",
      link: { href: "/employer/organisation/verification", label: "See what to change" },
    });
    expect(notVerified("suspended")).toMatchObject({
      title: "Your organisation is suspended",
      meaning: "Your listings are hidden from students, and you cannot publish one while your organisation is suspended.",
      link: { href: "/employer/organisation/verification" },
    });
  });
});

describe("a new organisation", () => {
  const justSignedUp: Progress = {
    status: "pending",
    everVerified: false,
    checksSent: false,
    listings: 0,
    members: 1,
    invitations: 0,
    canInvite: true,
  };

  it("is new until it has been verified and has made a listing", () => {
    expect(isNew({ status: "pending", everVerified: false, listings: 0 })).toBe(true);
    expect(isNew({ status: "pending", everVerified: false, listings: 3 })).toBe(true);
    expect(isNew({ status: "rejected", everVerified: false, listings: 1 })).toBe(true);
    expect(isNew({ status: "verified", everVerified: true, listings: 0 })).toBe(true);
    expect(isNew({ status: "verified", everVerified: true, listings: 1 })).toBe(false);
  });

  it("is not new again when an established organisation has to be checked again", () => {
    expect(isNew({ status: "pending", everVerified: true, listings: 4 })).toBe(false);
    expect(isNew({ status: "rejected", everVerified: true, listings: 4 })).toBe(false);
  });

  it("is never treated as new while suspended", () => {
    expect(isNew({ status: "suspended", everVerified: false, listings: 0 })).toBe(false);
    expect(isNew({ status: "suspended", everVerified: true, listings: 0 })).toBe(false);
    expect(firstSteps({ ...justSignedUp, status: "suspended" })).toBeNull();
  });

  it("goes by the status if the date it was verified is missing", () => {
    expect(isNew({ status: "verified", everVerified: false, listings: 2 })).toBe(false);
  });

  it("gets its first steps in order: the checks, a listing, a colleague", () => {
    const steps = firstSteps(justSignedUp);
    expect(steps?.map((step) => step.key)).toEqual(["checks", "listing", "colleague"]);
    expect(steps?.map((step) => step.title)).toEqual([
      "Finish your organisation's checks",
      "Create a listing",
      "Invite a colleague",
    ]);
    expect(steps?.map((step) => step.state.label)).toEqual(["Waiting to be verified", "To do", "To do"]);
    expect(steps?.map((step) => step.link)).toEqual([
      { href: "/employer/organisation/verification", label: "See what we need from you" },
      { href: "/employer/listings/new", label: "Create a listing" },
      { href: "/employer/team", label: "See your team" },
    ]);
  });

  it("is told it can write a draft before it is verified, and not that students can apply", () => {
    const [, listing] = firstSteps(justSignedUp) ?? [];
    expect(listing?.text).toBe(
      "A listing is your advert for a placement. You can write one now and save it as a draft, then publish it once your organisation is verified.",
    );
    const [, afterwards] = firstSteps({ ...justSignedUp, status: "verified", everVerified: true }) ?? [];
    expect(afterwards?.text).toBe("A listing is your advert for a placement. Students can apply once you publish it.");
  });

  it("sees each step ticked off as it is done", () => {
    const withDraft = firstSteps({ ...justSignedUp, listings: 1 });
    expect(withDraft?.map((step) => step.state.label)).toEqual(["Waiting to be verified", "Done", "To do"]);
    expect(withDraft?.[1]?.text).toBe("You have made your first listing. You can publish it once your organisation is verified.");
    expect(withDraft?.[1]?.link).toEqual({ href: "/employer/listings", label: "See your listings" });

    const verified = firstSteps({ ...justSignedUp, status: "verified", everVerified: true });
    expect(verified?.map((step) => step.state.label)).toEqual(["Done", "To do", "To do"]);
    expect(verified?.[0]).toEqual({
      key: "checks",
      title: "Finish your organisation's checks",
      state: { label: "Done", tone: "success" },
      text: "Your organisation is verified.",
    });
  });

  it("has no first steps left once it is verified and has a listing", () => {
    expect(firstSteps({ ...justSignedUp, status: "verified", everVerified: true, listings: 1 })).toBeNull();
  });

  it("is told there is nothing more to do once it has given us everything, and is still waiting", () => {
    const [checks] = firstSteps({ ...justSignedUp, checksSent: true }) ?? [];
    expect(checks).toEqual({
      key: "checks",
      title: "Finish your organisation's checks",
      state: { label: "Waiting to be verified", tone: "warning" },
      text: "You have given us everything we need. There is nothing more for you to do: we will check it and send you a notification.",
      link: { href: "/employer/organisation/verification", label: "See your checks and documents" },
    });
  });

  it("is told plainly when we could not verify it", () => {
    const [checks] = firstSteps({ ...justSignedUp, status: "rejected" }) ?? [];
    expect(checks).toEqual({
      key: "checks",
      title: "Finish your organisation's checks",
      state: { label: "Not verified", tone: "error" },
      text: "We could not verify your organisation. Students cannot see your listings until it is verified.",
      link: { href: "/employer/organisation/verification", label: "See what to change" },
    });
  });

  it("knows a colleague has joined, or has been invited and not joined yet", () => {
    const joined = firstSteps({ ...justSignedUp, members: 2 })?.[2];
    expect(joined).toMatchObject({ state: { label: "Done" }, text: "There are 2 people in your organisation." });
    const invited = firstSteps({ ...justSignedUp, invitations: 1 })?.[2];
    expect(invited).toMatchObject({
      state: { label: "Invited", tone: "info" },
      text: "You have invited someone. They have not joined yet.",
      link: { href: "/employer/team", label: "See your team" },
    });
  });

  it("is told it can invite colleagues once it is verified, and offered to then", () => {
    for (const status of ["pending", "rejected"] as const) {
      expect(firstSteps({ ...justSignedUp, status })?.[2]).toEqual({
        key: "colleague",
        title: "Invite a colleague",
        state: { label: "To do", tone: "neutral" },
        text: "You can invite colleagues once your organisation is verified.",
        link: { href: "/employer/team", label: "See your team" },
      });
    }
    expect(firstSteps({ ...justSignedUp, status: "verified", everVerified: true })?.[2]).toMatchObject({
      state: { label: "To do" },
      text: "If someone else will help with placements, invite them. They can then work on listings, applications and placements with you.",
      link: { href: "/employer/team", label: "Invite a colleague" },
    });
  });

  it("does not offer to invite to someone who cannot", () => {
    const step = firstSteps({ ...justSignedUp, status: "verified", everVerified: true, canInvite: false })?.[2];
    expect(step).toMatchObject({
      state: { label: "To do" },
      text: "An admin of your organisation can invite your colleagues.",
      link: { href: "/employer/team", label: "See your team" },
    });
    expect(firstSteps({ ...justSignedUp, canInvite: false })?.[2]).toMatchObject({
      text: "An admin of your organisation can invite your colleagues once it is verified.",
      link: { href: "/employer/team", label: "See your team" },
    });
  });

  it("never shouts", () => {
    const everything = [
      ...(firstSteps(justSignedUp) ?? []),
      ...(firstSteps({ ...justSignedUp, status: "rejected", listings: 1, members: 3 }) ?? []),
      ...(firstSteps({ ...justSignedUp, status: "verified", everVerified: true, invitations: 2 }) ?? []),
    ];
    expect(everything.length).toBe(9);
    for (const step of everything) expect(`${step.title} ${step.state.label} ${step.text} ${step.link?.label ?? ""}`).not.toContain("!");
  });
});
