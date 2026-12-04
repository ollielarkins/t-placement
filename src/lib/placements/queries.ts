import "server-only";
import { cache } from "react";
import { getStudents, studentOr } from "@/lib/applications/students";
import { getClient } from "@/lib/auth/session";
import { DataError, rowOf, rowsOf } from "@/lib/errors";
import { isUuid } from "@/lib/listings/ids";
import { PLACEMENT_FILTERS, statusesUnder, type PlacementFilter } from "./filters";
import { getHoursTotals } from "./hours";
import { NO_HOURS } from "./words";

// Reading placements for the employer's screens.
//
// Row-level security already limits an employer to its own placements. The organisation is
// named in every query all the same, so that what a page shows never depends on that one
// rule alone. A placement a student found for themselves has no listing and no application
// behind it, so nothing here assumes either.

// A day's hours that are waiting for the employer have never been reviewed since the student
// last sent them: log_hours() clears the review when a day is sent again, and review_hours()
// is the only thing that confirms or queries a day, and it always records when. So "waiting"
// is asked for twice over: by its status, which is what the word means, and by having no
// review, which is what lets the question be quick. The database runs its access rules on
// every row before it looks at a status, and most of a placement's days are confirmed ones;
// it can leave out the days that have a review before it runs the rules. With a hundred
// placements of 45 days each, the count takes about 20 ms this way and about 600 ms without.
const NOT_REVIEWED = null;

// How many placements are under one tab. The tabs and the dashboard both count with this,
// so a number on the dashboard is the number on the tab it leads to.
export async function countPlacementsUnder(organisationId: string, filter: PlacementFilter): Promise<number> {
  const supabase = await getClient();
  const statuses = statusesUnder(filter);
  const { count, error } = statuses
    ? await supabase
        .from("placements")
        .select("id", { count: "exact", head: true })
        .eq("employer_id", organisationId)
        .in("status", statuses)
    : // Placements with at least one day of hours waiting. The inner join keeps only
      // those, and each placement is counted once however many days are waiting.
      await supabase
        .from("placements")
        .select("id, waiting:hours_logs!inner(id)", { count: "exact", head: true })
        .eq("employer_id", organisationId)
        .eq("waiting.status", "submitted")
        .is("waiting.reviewed_at", NOT_REVIEWED);
  if (error) throw new DataError("Counting placements", error);
  return count ?? 0;
}

// How many placements are under each tab.
export async function countPlacements(organisationId: string): Promise<Record<PlacementFilter, number>> {
  const counts = await Promise.all(
    PLACEMENT_FILTERS.map(async (filter) => [filter, await countPlacementsUnder(organisationId, filter)] as const),
  );
  return Object.fromEntries(counts) as Record<PlacementFilter, number>;
}

const SUMMARY_COLUMNS = "id, role_title, status, start_date, end_date, hours_target, student_id";

// One page of the organisation's placements under a tab, newest first, each with what the
// employer may know about the student and where the hours stand.
export async function listPlacements(organisationId: string, options: { filter: PlacementFilter; from: number; to: number }) {
  const supabase = await getClient();
  const statuses = statusesUnder(options.filter);
  const rows = statuses
    ? rowsOf(
        await supabase
          .from("placements")
          .select(SUMMARY_COLUMNS)
          .eq("employer_id", organisationId)
          .in("status", statuses)
          .order("created_at", { ascending: false })
          .order("id")
          .range(options.from, options.to),
        "Reading placements",
      )
    : rowsOf(
        await supabase
          .from("placements")
          .select(`${SUMMARY_COLUMNS}, waiting:hours_logs!inner(id)`)
          .eq("employer_id", organisationId)
          .eq("waiting.status", "submitted")
          .is("waiting.reviewed_at", NOT_REVIEWED)
          // One waiting day is enough to know the placement belongs here.
          .limit(1, { referencedTable: "waiting" })
          .order("created_at", { ascending: false })
          .order("id")
          .range(options.from, options.to),
        "Reading placements with hours to confirm",
      );

  const [students, hours] = await Promise.all([
    getStudents(rows.map((row) => row.student_id)),
    getHoursTotals(rows.map((row) => row.id)),
  ]);
  return rows.map((row) => ({
    id: row.id,
    role_title: row.role_title,
    status: row.status,
    start_date: row.start_date,
    end_date: row.end_date,
    hours_target: row.hours_target,
    student: studentOr(students, row.student_id),
    hours: hours.get(row.id) ?? NO_HOURS,
  }));
}

export type PlacementSummary = Awaited<ReturnType<typeof listPlacements>>[number];

// One of the organisation's placements, or null when there is no such placement or it is
// someone else's. Cached for the request.
export const getPlacement = cache(async (organisationId: string, id: string) => {
  if (!isUuid(id)) return null;
  const supabase = await getClient();
  const row = rowOf(
    await supabase
      .from("placements")
      .select(
        "id, source, role_title, status, status_reason, paused_by_side, start_date, end_date, hours_target, student_id, application_id, college_decided_at, created_at, listing:listings(id, title, employer_id)",
      )
      .eq("id", id)
      .eq("employer_id", organisationId)
      .maybeSingle(),
    "Reading a placement",
  );
  if (!row) return null;

  const [students, thread] = await Promise.all([
    getStudents([row.student_id]),
    supabase.from("message_threads").select("id").eq("placement_id", row.id).maybeSingle(),
  ]);
  const { student_id, listing, ...placement } = row;
  return {
    ...placement,
    student: studentOr(students, student_id),
    // The listing the placement came from, when there is one and it is this organisation's.
    listing: listing && listing.employer_id === organisationId ? { id: listing.id, title: listing.title } : null,
    threadId: rowOf(thread, "Reading a placement's thread")?.id ?? null,
  };
});

export type Placement = NonNullable<Awaited<ReturnType<typeof getPlacement>>>;
