import "server-only";
import { getClient } from "@/lib/auth/session";
import { DataError, rowOf, rowsOf } from "@/lib/errors";
import { isUuid } from "@/lib/listings/ids";
import { everyRow } from "./every-row";
import { CONFIRM_AT_ONCE } from "./form";
import { HOURS_CONFIRMED, HOURS_SOME_CHANGED, HOURS_SOME_FAILED, hoursNotice, type HoursNotice } from "./notices";
import { confirmedWindow, NO_HOURS, totalHours, type HoursStatus, type HoursTotals, type TimeWindow } from "./words";

// Reading the hours a student has logged against a placement.
//
// Callers pass placements they have already checked belong to the organisation (see
// queries.ts). Row-level security also limits an employer to the hours of its own placements.

// The API cannot add numbers up, so totals are worked out here from every row. It also
// hands back a limited number of rows for one request, so they are read a batch at a time
// (see every-row.ts).
const ROWS_A_REQUEST = 1000;

type HoursRow = { id: string; placement_id: string; hours: number; status: HoursStatus };

async function readAllHours(placementIds: string[]): Promise<HoursRow[]> {
  const supabase = await getClient();
  return everyRow<HoursRow>(async (lastId) => {
    let query = supabase
      .from("hours_logs")
      .select("id, placement_id, hours, status", lastId === null ? { count: "exact" } : undefined)
      .in("placement_id", placementIds);
    if (lastId !== null) query = query.gt("id", lastId);
    const { data, count, error } = await query.order("id").limit(ROWS_A_REQUEST);
    if (error) throw new DataError("Reading hours", error);
    return { rows: data, count };
  });
}

// Confirmed, waiting and queried hours for each of these placements. A placement with no
// hours logged yet gets noughts.
export async function getHoursTotals(placementIds: string[]): Promise<Map<string, HoursTotals>> {
  const totals = new Map<string, HoursTotals>(placementIds.map((id) => [id, NO_HOURS]));
  if (placementIds.length === 0) return totals;

  const byPlacement = new Map<string, HoursRow[]>();
  for (const row of await readAllHours(placementIds)) {
    const rows = byPlacement.get(row.placement_id);
    if (rows) rows.push(row);
    else byPlacement.set(row.placement_id, [row]);
  }
  for (const [id, rows] of byPlacement) totals.set(id, totalHours(rows));
  return totals;
}

// How many confirmed days the placement page shows to begin with, and when asked for all.
export const LATEST_CONFIRMED = 50;
export const MOST_CONFIRMED = 500;
// As many queried days as the page lists. There are rarely more than a handful.
export const MOST_QUERIED = 50;

const ENTRY_COLUMNS = "id, work_date, hours, note, status, review_note, reviewed_at";

export type HoursEntry = {
  id: string;
  // The day worked, as the database writes dates (2027-01-18).
  work_date: string;
  hours: number;
  // What the student wrote about the day, if anything.
  note: string | null;
  status: HoursStatus;
  // What the employer asked when querying the day.
  review_note: string | null;
  reviewed_at: string | null;
};

export type HoursLog = {
  // Sums and counts across every day logged, not only the days listed below.
  totals: HoursTotals;
  // Days waiting to be confirmed, earliest first: at most CONFIRM_AT_ONCE of them.
  waiting: HoursEntry[];
  // Days the student has been asked to check, earliest first: at most MOST_QUERIED.
  queried: HoursEntry[];
  // Days already confirmed, latest first: the latest LATEST_CONFIRMED, or up to
  // MOST_CONFIRMED when all were asked for.
  confirmed: HoursEntry[];
};

// Everything the placement page shows about hours.
export async function getHoursLog(placementId: string, options: { all?: boolean } = {}): Promise<HoursLog> {
  const supabase = await getClient();
  const entries = (status: HoursStatus) =>
    supabase.from("hours_logs").select(ENTRY_COLUMNS).eq("placement_id", placementId).eq("status", status);
  const [totals, waiting, queried, confirmed] = await Promise.all([
    getHoursTotals([placementId]),
    entries("submitted").order("work_date").order("id").limit(CONFIRM_AT_ONCE),
    entries("queried").order("work_date").order("id").limit(MOST_QUERIED),
    entries("confirmed")
      .order("work_date", { ascending: false })
      .order("id")
      .limit(options.all ? MOST_CONFIRMED : LATEST_CONFIRMED),
  ]);
  return {
    totals: totals.get(placementId) ?? NO_HOURS,
    waiting: rowsOf(waiting, "Reading hours waiting to be confirmed"),
    queried: rowsOf(queried, "Reading queried hours"),
    confirmed: rowsOf(confirmed, "Reading confirmed hours"),
  };
}

// One day's hours on a placement, or null when there is no such entry on that placement.
export async function getHoursEntry(placementId: string, entryId: string): Promise<HoursEntry | null> {
  if (!isUuid(entryId)) return null;
  const supabase = await getClient();
  return rowOf(
    await supabase.from("hours_logs").select(ENTRY_COLUMNS).eq("placement_id", placementId).eq("id", entryId).maybeSingle(),
    "Reading a day's hours",
  );
}

// The days this person confirmed on a placement within a stretch of time (see
// confirmedWindow in words.ts), earliest first. The page uses it straight after hours are
// confirmed, to say exactly which were. Returns null when there are more than one press of
// the button could have confirmed: the address has been changed, and the page should then
// say no more than it knows.
export async function hoursConfirmedIn(
  placementId: string,
  reviewerId: string,
  window: TimeWindow,
): Promise<{ work_date: string; hours: number }[] | null> {
  const supabase = await getClient();
  const rows = rowsOf(
    await supabase
      .from("hours_logs")
      .select("work_date, hours")
      .eq("placement_id", placementId)
      .eq("status", "confirmed")
      .eq("reviewed_by", reviewerId)
      .gte("reviewed_at", new Date(window.since).toISOString())
      .lte("reviewed_at", new Date(window.until).toISOString())
      .order("work_date")
      .limit(CONFIRM_AT_ONCE + 1),
    "Reading the hours just confirmed",
  );
  return rows.length > CONFIRM_AT_ONCE ? null : rows;
}

type Param = string | string[] | undefined;

// What the hours part of the placement page says straight after hours were confirmed or
// queried. The address says which message (?notice=…) and, for hours that were confirmed,
// when (?since=…&until=…). Which days they were is then read from the database, so the
// page names what was really confirmed and not what an address claims.
export async function getHoursOutcome(
  placementId: string,
  reviewerId: string,
  query: { notice?: Param; since?: Param; until?: Param },
): Promise<HoursNotice | null> {
  const namesDays =
    query.notice === HOURS_CONFIRMED || query.notice === HOURS_SOME_CHANGED || query.notice === HOURS_SOME_FAILED;
  if (!namesDays) return hoursNotice(query.notice, null);

  const window = confirmedWindow(query.since, query.until);
  const confirmed = window ? await hoursConfirmedIn(placementId, reviewerId, window) : null;
  // The address gives a time when this person confirmed nothing on this placement. It has
  // been changed by hand or belongs to another placement, so the page says nothing.
  if (confirmed && confirmed.length === 0) return null;
  return hoursNotice(query.notice, confirmed);
}
