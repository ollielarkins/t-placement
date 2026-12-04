import type { Route } from "next";
import type { BadgeTone } from "@/components/ui/display";
import { applicationsLink } from "@/lib/applications/links";
import type { VerificationStatus } from "@/lib/auth/session";
import { VERIFICATION_STATUS_BADGE } from "@/lib/labels";
import { listingsLink } from "@/lib/listings/links";
import { HOURS_TO_CONFIRM, READY_TO_START } from "@/lib/placements/filters";
import { placementsLink } from "@/lib/placements/links";

// What the dashboard says. Nothing here reads the database, so all of it is unit-tested.

// ---------------------------------------------------------------------------
// The counts
// ---------------------------------------------------------------------------

// Things that are waiting for the employer to do something, then where the rest stands.
export const WAITING_FOR_YOU = ["newApplications", "readyToStart", "hoursToConfirm"] as const;
export const WHERE_THINGS_STAND = ["offersOut", "liveListings"] as const;

export type CountKey = (typeof WAITING_FOR_YOU)[number] | (typeof WHERE_THINGS_STAND)[number];
export type DashboardCounts = Record<CountKey, number>;

const LABELS: Record<CountKey, readonly [one: string, many: string]> = {
  newApplications: ["new application", "new applications"],
  readyToStart: ["placement ready to start", "placements ready to start"],
  hoursToConfirm: ["placement with hours to confirm", "placements with hours to confirm"],
  offersOut: ["offer waiting for the student", "offers waiting for students"],
  liveListings: ["live listing", "live listings"],
};

// What a number counts, to be read straight after it: "1 new application", "0 live listings".
export function countLabel(key: CountKey, count: number): string {
  return LABELS[key][count === 1 ? 0 : 1];
}

// A line under each number saying what is being counted. It reads the same whatever the number.
export function countHint(key: CountKey, organisationVerified: boolean): string {
  switch (key) {
    case "newApplications":
      return "Applications waiting for your answer.";
    case "readyToStart":
      return "Approved by the college and waiting for you to confirm the student has started.";
    case "hoursToConfirm":
      return "Placements where the student has logged hours for you to confirm.";
    case "offersOut":
      return "Offers you have made that the student has not answered yet.";
    case "liveListings":
      return organisationVerified
        ? "Listings you have published."
        : "Published, but students cannot see them until your organisation is verified.";
  }
}

// The list a number leads to: the tab that shows exactly what was counted.
export function countLink(key: CountKey): Route {
  switch (key) {
    case "newApplications":
      return applicationsLink({ status: "applied" });
    case "offersOut":
      return applicationsLink({ status: "offered" });
    case "readyToStart":
      return placementsLink({ status: READY_TO_START });
    case "hoursToConfirm":
      return placementsLink({ status: HOURS_TO_CONFIRM });
    case "liveListings":
      return listingsLink({ status: "live" });
  }
}

// How many things are waiting for the employer altogether.
export function waitingForYou(counts: DashboardCounts): number {
  return WAITING_FOR_YOU.reduce((sum, key) => sum + counts[key], 0);
}

// ---------------------------------------------------------------------------
// An organisation that is not verified
// ---------------------------------------------------------------------------

const CHECKS: Route = "/employer/organisation/verification";

export type NotVerified = { title: string; meaning: string; link: { href: Route; label: string } };

// What we say once an organisation that is waiting has given us everything: the same words
// as its checks page.
const WITH_US = "You have given us everything we need. There is nothing more for you to do: we will check it and send you a notification.";
const SEE_CHECKS = "See your checks and documents";

// What it means for an employer not to be verified, and where to go about it. Nothing for
// a verified organisation. `checksSent` is whether everything we ask for has been given,
// which only matters while the organisation is waiting.
export function notVerified(status: VerificationStatus, checksSent = false): NotVerified | null {
  switch (status) {
    case "verified":
      return null;
    case "pending":
      if (checksSent) {
        return {
          title: "We are checking your organisation",
          meaning: `${WITH_US} Until your organisation is verified, students cannot see your listings and you cannot publish one. You can still write listings and save them as drafts.`,
          link: { href: CHECKS, label: SEE_CHECKS },
        };
      }
      return {
        title: "Finish your organisation's checks",
        meaning:
          "We check every employer before students can see their listings. Until your organisation is verified, students cannot see your listings and you cannot publish one. You can still write listings and save them as drafts.",
        link: { href: CHECKS, label: "See what we need from you" },
      };
    case "rejected":
      return {
        title: "We could not verify your organisation",
        meaning: "Students cannot see your listings, and you cannot publish one, until your organisation is verified.",
        link: { href: CHECKS, label: "See what to change" },
      };
    case "suspended":
      return {
        title: "Your organisation is suspended",
        meaning: "Your listings are hidden from students, and you cannot publish one while your organisation is suspended.",
        link: { href: CHECKS, label: SEE_CHECKS },
      };
  }
}

// ---------------------------------------------------------------------------
// First steps, for an organisation that is new
// ---------------------------------------------------------------------------

export type Progress = {
  status: VerificationStatus;
  // Whether T-Placement has ever verified the organisation.
  everVerified: boolean;
  // Whether the organisation has given everything its checks ask for, so that nothing more
  // is needed from it. Only read while it is waiting to be verified.
  checksSent: boolean;
  // Listings in any status, drafts included.
  listings: number;
  // People in the organisation, the reader included.
  members: number;
  // Invitations that have been sent and not yet taken up.
  invitations: number;
  // Whether the reader may invite people: only an organisation's admins can.
  canInvite: boolean;
};

export type Step = {
  key: "checks" | "listing" | "colleague";
  title: string;
  // Where the step stands, in words: never by colour alone.
  state: { label: string; tone: BadgeTone };
  text: string;
  link?: { href: Route; label: string };
};

const DONE = { label: "Done", tone: "success" } as const;
const TO_DO = { label: "To do", tone: "neutral" } as const;

// An organisation is new until it has been verified and has made its first listing. A
// suspended organisation is never treated as new: it has other things to hear first.
export function isNew(progress: Pick<Progress, "status" | "everVerified" | "listings">): boolean {
  if (progress.status === "suspended") return false;
  const verifiedOnce = progress.everVerified || progress.status === "verified";
  return !verifiedOnce || progress.listings === 0;
}

// The first three things to do, in order, each with where it stands. Null once the
// organisation is no longer new.
export function firstSteps(progress: Progress): Step[] | null {
  if (!isNew(progress)) return null;
  const { status } = progress;
  const verified = status === "verified";
  const unverified = notVerified(status, progress.checksSent);
  const withUs = status === "pending" && progress.checksSent;

  const checks: Step = unverified
    ? {
        key: "checks",
        title: "Finish your organisation's checks",
        state: VERIFICATION_STATUS_BADGE[status],
        text:
          status === "rejected"
            ? "We could not verify your organisation. Students cannot see your listings until it is verified."
            : withUs
              ? WITH_US
              : "We check every employer before students can see their listings.",
        link: unverified.link,
      }
    : { key: "checks", title: "Finish your organisation's checks", state: DONE, text: "Your organisation is verified." };

  const listing: Step =
    progress.listings > 0
      ? {
          key: "listing",
          title: "Create a listing",
          state: DONE,
          text: verified ? "You have made your first listing." : "You have made your first listing. You can publish it once your organisation is verified.",
          link: { href: listingsLink(), label: "See your listings" },
        }
      : {
          key: "listing",
          title: "Create a listing",
          state: TO_DO,
          text: verified
            ? "A listing is your advert for a placement. Students can apply once you publish it."
            : "A listing is your advert for a placement. You can write one now and save it as a draft, then publish it once your organisation is verified.",
          link: { href: "/employer/listings/new", label: "Create a listing" },
        };

  return [checks, listing, colleagueStep(progress)];
}

function colleagueStep(progress: Progress): Step {
  const base = { key: "colleague", title: "Invite a colleague" } as const;
  const team = { href: "/employer/team", label: "See your team" } as const;
  if (progress.members > 1) {
    return { ...base, state: DONE, text: `There are ${progress.members} people in your organisation.`, link: team };
  }
  if (progress.invitations > 0) {
    return {
      ...base,
      state: { label: "Invited", tone: "info" },
      text: "You have invited someone. They have not joined yet.",
      link: team,
    };
  }
  // Only a verified organisation can invite anyone, so until then the step says when.
  if (progress.status !== "verified") {
    const text = progress.canInvite
      ? "You can invite colleagues once your organisation is verified."
      : "An admin of your organisation can invite your colleagues once it is verified.";
    return { ...base, state: TO_DO, text, link: team };
  }
  if (!progress.canInvite) {
    return { ...base, state: TO_DO, text: "An admin of your organisation can invite your colleagues.", link: team };
  }
  return {
    ...base,
    state: TO_DO,
    text: "If someone else will help with placements, invite them. They can then work on listings, applications and placements with you.",
    link: { href: "/employer/team", label: "Invite a colleague" },
  };
}
