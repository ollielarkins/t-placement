import { formatDate } from "@/lib/format";
import type { Database } from "@/lib/supabase/database.types";
import { isBlank } from "@/lib/validation";
import { characters } from "./form";

// What a listing needs before it can go live.
//
// The database is what decides (set_listing_status and the check_listing trigger). The
// same checks are repeated here so that the listing page can show a checklist before the
// employer presses "Publish", instead of leaving them to find out one refusal at a time.
// If the two ever disagree the database wins, and its message is shown.

type Enums = Database["public"]["Enums"];
type ListingRow = Database["public"]["Tables"]["listings"]["Row"];

export const DESCRIPTION_MIN = 50;

export type PublishFields = Pick<ListingRow, "description" | "route_id" | "postcode" | "start_date" | "closing_date">;

export type PublishCheck = {
  key: "organisation" | "description" | "route" | "postcode" | "start_date" | "closing_date";
  // What is needed, worded so it reads properly whether or not it is done.
  label: string;
  done: boolean;
  // Where things stand, when it is not done.
  detail?: string;
};

// The database compares dates with its own "today", which is the date in UTC. Using the UK
// date here would disagree with it for an hour after midnight in summer.
export function databaseToday(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

// The description's length as the database measures it: without the spaces and line breaks
// at either end, and none at all when nothing in it can be read.
export function descriptionLength(description: string): number {
  if (isBlank(description)) return 0;
  return characters(description.replace(/^[ \t\n\r]+|[ \t\n\r]+$/g, ""));
}

const NOT_VERIFIED: Record<Exclude<Enums["verification_status"], "verified">, string> = {
  pending: "We have not verified your organisation yet.",
  rejected: "We could not verify your organisation.",
  suspended: "Your organisation is suspended.",
};

export function publishChecks(
  listing: PublishFields,
  organisationStatus: Enums["verification_status"],
  today: string,
): PublishCheck[] {
  const length = descriptionLength(listing.description);
  const closingDatePassed = listing.closing_date !== null && listing.closing_date < today;
  return [
    {
      key: "organisation",
      label: "Your organisation is verified",
      done: organisationStatus === "verified",
      detail: organisationStatus === "verified" ? undefined : NOT_VERIFIED[organisationStatus],
    },
    {
      key: "description",
      label: `A description of at least ${DESCRIPTION_MIN} characters`,
      done: length >= DESCRIPTION_MIN,
      detail: length === 0 ? "There is no description yet." : `The description has ${length} so far.`,
    },
    { key: "route", label: "A route", done: listing.route_id !== null },
    { key: "postcode", label: "A postcode", done: !isBlank(listing.postcode) },
    { key: "start_date", label: "A start date", done: listing.start_date !== null },
    {
      key: "closing_date",
      label: "A closing date that has not passed, or no closing date",
      done: !closingDatePassed,
      detail: closingDatePassed
        ? `The closing date, ${formatDate(listing.closing_date)}, has passed. Change it or remove it.`
        : undefined,
    },
  ];
}

export function readyToPublish(checks: PublishCheck[]): boolean {
  return checks.every((check) => check.done);
}

// While a listing is live the database checks it again on every save. These are the same
// checks, made first so each message can sit beside its field. A closing date that has
// already passed is only a problem if it was changed in this save: a listing whose closing
// date went by on its own can still have a typo fixed.
export function liveListingErrors(
  answers: PublishFields,
  previousClosingDate: string | null,
  today: string,
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (descriptionLength(answers.description) < DESCRIPTION_MIN) {
    errors.description = `A live listing needs a description of at least ${DESCRIPTION_MIN} characters`;
  }
  if (answers.route_id === null) errors.route_id = "A live listing needs a route";
  if (isBlank(answers.postcode)) errors.postcode = "A live listing needs a postcode";
  if (answers.start_date === null) errors.start_date = "A live listing needs a start date";
  if (answers.closing_date !== null && answers.closing_date < today && answers.closing_date !== previousClosingDate) {
    errors.closing_date = "Enter a closing date that has not passed, or leave it empty";
  }
  return errors;
}
