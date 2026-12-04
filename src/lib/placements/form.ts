import { z } from "zod";
import { REPORT_CATEGORIES } from "@/lib/labels";
import { characters, plainNewlines } from "@/lib/listings/form";
import { isUuid } from "@/lib/listings/ids";
import type { Database } from "@/lib/supabase/database.types";
import { isBlank } from "@/lib/validation";

// What the placement forms ask for, and how each answer is checked.

export const REASON_MAX = 1000;
export const QUERY_NOTE_MAX = 1000;
// The database takes a report of 1 to 5,000 characters.
export const CONCERN_MAX = 5000;

// A box that must have something a person can read in it and must not run on for ever.
// Line breaks count as one character and length is counted the way the database counts it.
function neededText(missing: string, tooLong: string, max: number) {
  return z
    .string(missing)
    .transform(plainNewlines)
    .superRefine((value, context) => {
      const length = characters(value);
      if (isBlank(value)) context.addIssue({ code: "custom", message: missing });
      else if (length > max) context.addIssue({ code: "custom", message: tooLong });
    });
}

const SHORTER_REASON = "Write a shorter reason, 1,000 characters or fewer";

// The database insists on a reason for a pause and for an early end, and keeps it with the
// placement, where the student and their college can read it.
export const pauseSchema = z.object({
  reason: neededText("Say why you are pausing the placement", SHORTER_REASON, REASON_MAX),
});

export const endEarlySchema = z.object({
  reason: neededText("Say why the placement is ending", SHORTER_REASON, REASON_MAX),
});

// Asking the student to check a day's hours. The student reads the note.
export const queryHoursSchema = z.object({
  note: neededText("Say what needs checking", "Write a shorter note, 1,000 characters or fewer", QUERY_NOTE_MAX),
});

// ---------------------------------------------------------------------------
// Reporting a concern
// ---------------------------------------------------------------------------

type ReportCategory = Database["public"]["Enums"]["report_category"];

// The kinds of concern offered on a placement, in the order shown. "A problem with a
// listing" is left out: that is for someone looking at an advert, not at a placement.
export const CONCERN_CATEGORIES = ["safeguarding", "conduct", "health_and_safety", "other"] as const satisfies readonly ReportCategory[];

export type ConcernCategory = (typeof CONCERN_CATEGORIES)[number];

export const concernChoices: [ConcernCategory, string][] = CONCERN_CATEGORIES.map((category) => [
  category,
  REPORT_CATEGORIES[category],
]);

const CHOOSE_A_KIND = "Choose what kind of concern it is";

// Nothing is chosen for the person: a concern filed under the wrong heading could be read
// by the wrong people first.
export const concernSchema = z.object({
  category: z
    .string(CHOOSE_A_KIND)
    .optional()
    .transform((value, context): ConcernCategory => {
      const category = CONCERN_CATEGORIES.find((each) => each === value);
      if (!category) {
        context.addIssue({ code: "custom", message: CHOOSE_A_KIND });
        return z.NEVER;
      }
      return category;
    }),
  body: neededText("Say what happened", "Write a shorter report, 5,000 characters or fewer", CONCERN_MAX),
});

// Sending the same report twice is nearly always a second press of the button. The same
// words from the same person about the same placement within this long are treated as one.
export const SAME_REPORT_MINUTES = 10;

// One person can send this many reports in that time before being asked to wait. It is set
// far above what anyone writing by hand would send, so that it only ever stops a flood:
// each report is sent to every T-Placement admin. The database keeps the same limit (more
// than 20 in ten minutes, or 50 in a day, is refused), so this only says it first, in the
// site's own words.
export const REPORTS_AT_ONCE = 20;

// ---------------------------------------------------------------------------
// Hours being confirmed
// ---------------------------------------------------------------------------

// A day's hours as the page showed them. The forms that confirm or query hours send this
// for each day, so that what is confirmed is what the employer was looking at: a student
// can change a day's hours until they are confirmed, and if they have, that day is left alone.
export type ShownHours = { id: string; hours: number };

// As many days as the page lists for confirming in one go. Each day is one call to the
// database, and a hosted request may only make so many calls.
export const CONFIRM_AT_ONCE = 25;

export const HOURS_FIELD = "entry";

// The value of the hidden field for one day: "<id>:<hours>".
export function shownHoursField(entry: ShownHours): string {
  return `${entry.id}:${entry.hours}`;
}

// Reads those fields back. Returns null when anything about them is not as the page wrote
// it (nothing sent, too many, a bad id, hours that are not a number the database could hold).
export function parseShownHours(values: readonly unknown[]): ShownHours[] | null {
  if (values.length === 0 || values.length > CONFIRM_AT_ONCE) return null;
  const entries = new Map<string, ShownHours>();
  for (const value of values) {
    if (typeof value !== "string") return null;
    const separator = value.indexOf(":");
    if (separator < 0) return null;
    const id = value.slice(0, separator).toLowerCase();
    const hours = value.slice(separator + 1);
    if (!isUuid(id) || !/^\d{1,2}(\.\d{1,2})?$/.test(hours)) return null;
    entries.set(id, { id, hours: Number(hours) });
  }
  return [...entries.values()];
}

// Whether the hours in the database are the hours the page showed, to the hundredth.
export function sameHours(shown: number, stored: number): boolean {
  return Math.round(shown * 100) === Math.round(stored * 100);
}
