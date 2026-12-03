import { confirmedSentence } from "./words";

// What the placement page says after an action (see src/lib/listings/notices.ts).
//
// These are for changes to the placement itself and are shown at the top of the page.
// Sending a message is not in the list: the thread says so itself, beside the box.
export const PLACEMENT_NOTICES: Record<string, string> = {
  "placement-started": "The placement has started. The student and their college have been told.",
  "placement-paused": "The placement is paused. The student and their college have been told.",
  "placement-resumed": "The placement is in progress again. The student and their college have been told.",
  "placement-ended": "The placement has ended early. The student and their college have been told.",
  "placement-not-going-ahead": "The placement will not go ahead. The student and their college have been told.",
  "placement-complete": "The placement is complete. The student and their college have been told.",
};

// After something is done to a day's hours the page comes back to the hours themselves,
// further down, so what happened is said there and not at the top.
export const HOURS_CONFIRMED = "hours-confirmed";
// Some of the days were confirmed and some were not.
export const HOURS_SOME_CHANGED = "hours-some-changed";
export const HOURS_SOME_FAILED = "hours-some-failed";
// None of them were.
export const HOURS_CHANGED = "hours-changed";
export const HOURS_ALREADY_CONFIRMED = "hours-already-confirmed";
export const HOURS_QUERIED = "hours-queried";

// What was done, and what was not. Either can be missing.
export type HoursNotice = { done?: string; problem?: string };

// The message for ?notice=<key>. `confirmed` is what the database says the person has just
// confirmed, so the message names exactly those days. The address only ever picks which of
// these messages is shown: it cannot put words or numbers of its own on the page.
export function hoursNotice(
  notice: string | string[] | undefined,
  confirmed: readonly { work_date: string; hours: number }[] | null,
): HoursNotice | null {
  switch (notice) {
    case HOURS_CONFIRMED:
      return { done: confirmedSentence(confirmed ?? []) };
    case HOURS_SOME_CHANGED:
      return {
        done: confirmedSentence(confirmed ?? []),
        problem: "Some days were not confirmed, because the student changed them after you opened this page. Check them below.",
      };
    case HOURS_SOME_FAILED:
      return { done: confirmedSentence(confirmed ?? []), problem: "Some days could not be confirmed. Try again." };
    case HOURS_CHANGED:
      return {
        problem: "Those hours were not confirmed, because the student changed them after you opened this page. Check them below.",
      };
    case HOURS_ALREADY_CONFIRMED:
      return { done: "Those hours had already been confirmed." };
    case HOURS_QUERIED:
      return { done: "You have asked the student to check those hours. They have been told." };
    default:
      return null;
  }
}
