import { formatDateTime } from "@/lib/format";
import { APPLICATION_STATUS } from "@/lib/labels";
import type { PlacementStatus } from "@/lib/placements/filters";
import { APPLICATION_STATUSES, type ApplicationStatus } from "./filters";

// Small pieces of wording about applications, kept together so every page says the same
// thing the same way.

export const NAME_NOT_GIVEN = "Name not given";

// A student is always called something, even if their profile has no name in it.
export function studentName(fullName: string | null | undefined): string {
  const name = fullName?.trim();
  return name ? name : NAME_NOT_GIVEN;
}

// The day something happened, in UK time: "18 January 2027".
export function dayOf(timestamp: string | null | undefined): string {
  return formatDateTime(timestamp).replace(/ at .*$/, "");
}

// Where an application stands, in a sentence for the employer.
export function statusMeaning(status: ApplicationStatus, placement: PlacementStatus | null = null): string {
  switch (status) {
    case "applied":
      return "This application is new. The student is waiting to hear from you.";
    case "shortlisted":
      return "You have shortlisted this application. The student has been told.";
    case "offered":
      return "You have made an offer. Waiting for the student to accept.";
    case "accepted":
      return "The student has accepted your offer.";
    case "rejected":
      return "You told the student this application was not successful.";
    case "withdrawn":
      // A placement that did not go ahead takes its application with it.
      if (placement === "rejected") return "The student accepted your offer, but their college did not approve the placement.";
      if (placement === "cancelled") return "The student accepted your offer, then cancelled the placement before their college approved it.";
      return "The student withdrew this application.";
  }
}

// When the database refuses to move an application it says so with its own names for the
// statuses ("An application cannot go from withdrawn to offered."). The site calls them
// something else, so that one message is put into the site's words. It usually means the
// application changed after the page was opened. Any other message is passed on as it is.
export function statusChangeMessage(message: string): string {
  const match = /^An application cannot go from (\w+) to \w+\.$/.exec(message);
  const from = APPLICATION_STATUSES.find((status) => status === match?.[1]);
  if (!from) return message;
  return `That cannot be done because this application's status is now "${APPLICATION_STATUS[from].label}".`;
}
