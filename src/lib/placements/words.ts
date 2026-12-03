import { formatDate } from "@/lib/format";
import { PLACEMENT_STATUS } from "@/lib/labels";
import type { Database } from "@/lib/supabase/database.types";
import { PLACEMENT_GROUP_KEYS, PLACEMENT_GROUPS, type PlacementSource, type PlacementStatus } from "./filters";

// Small pieces of wording and arithmetic about placements and their hours, kept together so
// every page says the same thing the same way. Nothing here reads the database.

export type HoursStatus = Database["public"]["Enums"]["hours_status"];

// ---------------------------------------------------------------------------
// Hours
// ---------------------------------------------------------------------------

// Hours are stored to two decimal places (7, 7.5, 6.25). Adding them as ordinary numbers
// can drift (0.1 + 0.2 is not quite 0.3), so sums are done in hundredths of an hour.
const toHundredths = (hours: number) => Math.round(hours * 100);

const wholeNumber = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });

// "7", "7.5", "6.25", "1,250": no trailing noughts.
export function formatHours(hours: number): string {
  const hundredths = Math.max(0, toHundredths(hours));
  const whole = wholeNumber.format(Math.floor(hundredths / 100));
  const part = hundredths % 100;
  if (part === 0) return whole;
  return `${whole}.${String(part).padStart(2, "0").replace(/0$/, "")}`;
}

// "1 hour", "7.5 hours", "0 hours".
export function hoursCount(hours: number): string {
  return toHundredths(hours) === 100 ? "1 hour" : `${formatHours(hours)} hours`;
}

// Each entry in the hours log is one day's hours: "1 day", "3 days".
export function daysCount(days: number): string {
  return days === 1 ? "1 day" : `${days} days`;
}

// "7 hours on 1 day", "14.5 hours over 2 days".
export function hoursOverDays(hours: number, days: number): string {
  return days === 1 ? `${hoursCount(hours)} on 1 day` : `${hoursCount(hours)} over ${days} days`;
}

export type HoursTotals = {
  // Hours the employer has confirmed. Only these count towards the target.
  confirmed: number;
  // Hours the student has logged that are waiting for the employer to confirm or query.
  waiting: number;
  // Hours the employer has asked the student to check.
  queried: number;
  // How many days (entries) are behind each number.
  confirmedDays: number;
  waitingDays: number;
  queriedDays: number;
};

export const NO_HOURS: HoursTotals = {
  confirmed: 0,
  waiting: 0,
  queried: 0,
  confirmedDays: 0,
  waitingDays: 0,
  queriedDays: 0,
};

export function totalHours(entries: readonly { hours: number; status: HoursStatus }[]): HoursTotals {
  const hundredths = { confirmed: 0, submitted: 0, queried: 0 };
  const days = { confirmed: 0, submitted: 0, queried: 0 };
  for (const entry of entries) {
    hundredths[entry.status] += toHundredths(entry.hours);
    days[entry.status] += 1;
  }
  return {
    confirmed: hundredths.confirmed / 100,
    waiting: hundredths.submitted / 100,
    queried: hundredths.queried / 100,
    confirmedDays: days.confirmed,
    waitingDays: days.submitted,
    queriedDays: days.queried,
  };
}

// Hours that still have to be confirmed before the target is reached. Never less than nought.
export function hoursStillNeeded(target: number, confirmed: number): number {
  return Math.max(0, toHundredths(target) - toHundredths(confirmed)) / 100;
}

// "21 of 315 hours confirmed", for beside the progress bar.
export function hoursProgress(confirmed: number, target: number): string {
  return `${formatHours(confirmed)} of ${formatHours(target)} hours confirmed`;
}

// Why a placement cannot be marked as complete yet, or nothing when it can.
export function completeBlocker(target: number, confirmed: number): string | null {
  const needed = hoursStillNeeded(target, confirmed);
  if (needed === 0) return null;
  const more = toHundredths(needed) === 100 ? "1 more hour needs" : `${formatHours(needed)} more hours need`;
  return `${more} to be confirmed before this placement can be marked as complete.`;
}

// What the button that confirms every listed day at once says. When the page lists only some
// of the days that are waiting, it says "these" and not "all".
export function confirmAllLabel(listedDays: number, listedHours: number, waitingDays: number): string {
  return `Confirm ${waitingDays > listedDays ? "these" : "all"} ${listedDays} days (${hoursCount(listedHours)})`;
}

// What the hours part of the page says when the student has logged nothing.
export function noHoursYet(status: PlacementStatus): string {
  switch (status) {
    case "awaiting_approval":
      return "The student can log hours once their college has approved the placement and it has started.";
    case "approved":
      return "The student can log hours once you confirm the placement has started.";
    case "in_progress":
      return "The student has not logged any hours yet.";
    case "paused":
      return "The student has not logged any hours, and cannot while the placement is paused.";
    default:
      return "No hours were logged.";
  }
}

// ---------------------------------------------------------------------------
// After hours are confirmed
// ---------------------------------------------------------------------------

// What the page says after hours have been confirmed: exactly which, read back from the
// database. With nothing to go on it says the least that is true.
export function confirmedSentence(entries: readonly { work_date: string; hours: number }[]): string {
  const [only] = entries;
  if (!only) return "The hours have been confirmed. The student has been told.";
  if (entries.length === 1) {
    return `You confirmed ${hoursCount(only.hours)} for ${formatDate(only.work_date)}. The student has been told.`;
  }
  const total = entries.reduce((sum, entry) => sum + toHundredths(entry.hours), 0) / 100;
  return `You confirmed ${daysCount(entries.length)} of hours, ${hoursCount(total)} in total. The student has been told.`;
}

// A stretch of time in milliseconds since 1970. After hours are confirmed the address
// carries one (?since=…&until=…): from the first of them being confirmed to the last. The
// page then reads back what that person confirmed in that time, so what it says comes from
// the database and not from the address.
export type TimeWindow = { since: number; until: number };

// Longer than one press of a "Confirm" button could take, with room to spare.
const LONGEST_CONFIRMING_MS = 10 * 60_000;

// The stretch of time that holds these moments (as the database writes them), or null when
// there is none to go on.
export function windowAround(moments: readonly (string | null | undefined)[]): TimeWindow | null {
  const times = moments.map((moment) => (moment ? Date.parse(moment) : Number.NaN)).filter((time) => Number.isFinite(time));
  if (times.length === 0) return null;
  // The database keeps finer time than a millisecond, so the end is rounded up.
  return { since: Math.floor(Math.min(...times)), until: Math.floor(Math.max(...times)) + 1 };
}

// Reads that stretch of time back from the address. Anything not shaped like one, or too
// long to be one press of a button, is ignored.
export function confirmedWindow(since: string | string[] | undefined, until: string | string[] | undefined): TimeWindow | null {
  if (typeof since !== "string" || typeof until !== "string") return null;
  if (!/^\d{12,14}$/.test(since) || !/^\d{12,14}$/.test(until)) return null;
  const window = { since: Number(since), until: Number(until) };
  if (window.until < window.since || window.until - window.since > LONGEST_CONFIRMING_MS) return null;
  return window;
}

// ---------------------------------------------------------------------------
// Concerns
// ---------------------------------------------------------------------------

// Said wherever a concern can be raised, and whenever a report could not be sent.
export const CALL_999 = "If someone is in immediate danger, call 999.";

// Who is told about a concern, said before it is sent. The database tells T-Placement and,
// only while the college has confirmed that the student is theirs, the staff of the
// student's college. `college` is the college's name once it has confirmed the student,
// and null until then.
export function whoIsToldOfReport(college: string | null): string {
  return college
    ? `Your report goes to T-Placement and to the student's college, ${college}.`
    : "Your report goes to T-Placement. The student's college will not be told, because it has not confirmed this student yet.";
}

// The same, said once the report has been sent: who else can read it.
export function whoCanReadReport(college: string | null): string {
  return college
    ? `The student's college, ${college}, can read it too.`
    : "The student's college cannot read it, because it has not confirmed this student yet.";
}

// ---------------------------------------------------------------------------
// Statuses
// ---------------------------------------------------------------------------

// Where a placement stands, in a sentence or two for the employer.
export function statusMeaning(status: PlacementStatus, source: PlacementSource): string {
  switch (status) {
    case "awaiting_approval":
      return source === "self_found"
        ? "The student added this placement themselves. Their college has to approve it before it can start. If you have not agreed this placement with the student, report a concern."
        : "The student accepted your offer. Their college has to approve the placement before it can start. You will be told when the college decides.";
    case "approved":
      return "The student's college has approved this placement. When the student starts, confirm it here so that they can log their hours.";
    case "in_progress":
      return "This placement is in progress. The student logs their hours and you confirm them.";
    case "paused":
      return "This placement is paused. The student cannot log hours until it is resumed.";
    case "complete":
      return "This placement is complete. It cannot be reopened.";
    case "ended_early":
      return "This placement ended early. It cannot be restarted.";
    case "rejected":
      return "The student's college did not approve this placement, so it is not going ahead. The college has told the student why. If you need to know more, send a message below.";
    case "cancelled":
      return "The student cancelled this placement before their college had decided on it.";
  }
}

// The heading for the reason kept with a placement, for the statuses where the reason is
// shown to the employer: a pause or an early end, whoever asked for it.
//
// The database keeps one reason per placement and does not clear it when the placement
// moves on, so a placement that is in progress again still carries the reason it was once
// paused for: that is not shown. Nor is the college's reason for not approving a placement
// or the student's for cancelling one. Those are written for the student or by them, and
// an employer is told no more about a student than it needs.
export function reasonHeading(status: PlacementStatus): string | null {
  if (status === "paused") return "Reason for the pause";
  if (status === "ended_early") return "Reason it ended";
  return null;
}

const ALL_STATUSES: readonly PlacementStatus[] = PLACEMENT_GROUP_KEYS.flatMap((group) => [...PLACEMENT_GROUPS[group]]);

// What a button says when the placement has moved on since the page it is on was opened
// (a colleague, or the college, got there first).
export function statusNowMessage(status: PlacementStatus): string {
  return `That cannot be done because this placement's status is now "${PLACEMENT_STATUS[status].label}".`;
}

// The database's refusals, put into the site's words where its own are not fit to show.
//
//   "You cannot move this placement from paused to complete."  uses its internal names for
//   the statuses. It nearly always means the placement changed after the page was opened.
//
//   "Only 7.00 of 14 hours are confirmed, ..."  is fine apart from the noughts.
//
// Any other message is passed on as it is.
export function placementChangeMessage(message: string): string {
  const move = /^You cannot move this placement from (\w+) to \w+\.$/.exec(message);
  const from = ALL_STATUSES.find((status) => status === move?.[1]);
  if (from) return statusNowMessage(from);

  const short = /^Only (\d+(?:\.\d+)?) of (\d+(?:\.\d+)?) hours are confirmed, so this placement cannot be marked complete yet\.$/.exec(message);
  if (short) {
    return `Only ${formatHours(Number(short[1]))} of ${formatHours(Number(short[2]))} hours are confirmed, so this placement cannot be marked as complete yet.`;
  }
  return message;
}
