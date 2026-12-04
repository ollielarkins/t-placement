import "server-only";
import { cache } from "react";
import { getClient } from "@/lib/auth/session";
import { DataError, rowOf, rowsOf } from "@/lib/errors";
import { isUuid } from "@/lib/listings/ids";
import { APPLICATION_STATUSES, type ApplicationFilter, type ApplicationStatus } from "./filters";
import { getStudents, studentOr } from "./students";

// Reading applications for the employer's screens.
//
// Row-level security already limits an employer to applications for its own listings. The
// organisation is named in every query all the same, so that what a page shows never
// depends on that one rule alone.

type Scope = { organisationId: string; listingId?: string };

// How many applications are in one status. With a listing, only that listing's
// applications are counted. The tabs and the dashboard both count with this, so a number
// on the dashboard is the number on the tab it leads to.
export async function countApplications(scope: Scope, status: ApplicationStatus): Promise<number> {
  const supabase = await getClient();
  let query = supabase
    .from("applications")
    .select("id, listing:listings!inner(employer_id)", { count: "exact", head: true })
    .eq("listing.employer_id", scope.organisationId)
    .eq("status", status);
  if (scope.listingId) query = query.eq("listing_id", scope.listingId);
  const { count, error } = await query;
  if (error) throw new DataError("Counting applications", error);
  return count ?? 0;
}

// How many applications there are in each status, for the tabs.
export async function countApplicationsByStatus(scope: Scope): Promise<Record<ApplicationStatus, number>> {
  const counts = await Promise.all(
    APPLICATION_STATUSES.map(async (status) => [status, await countApplications(scope, status)] as const),
  );
  return Object.fromEntries(counts) as Record<ApplicationStatus, number>;
}

// One page of applications, newest first, each with what the employer may know about the
// student.
export async function listApplications(scope: Scope, options: { status: ApplicationFilter; from: number; to: number }) {
  const supabase = await getClient();
  let query = supabase
    .from("applications")
    .select("id, status, created_at, student_id, listing:listings!inner(id, title)")
    .eq("listing.employer_id", scope.organisationId);
  if (options.status !== "all") query = query.eq("status", options.status);
  if (scope.listingId) query = query.eq("listing_id", scope.listingId);
  const rows = rowsOf(
    await query.order("created_at", { ascending: false }).order("id").range(options.from, options.to),
    "Reading applications",
  );
  const students = await getStudents(rows.map((row) => row.student_id));
  return rows.map(({ student_id, ...application }) => ({ ...application, student: studentOr(students, student_id) }));
}

export type ApplicationSummary = Awaited<ReturnType<typeof listApplications>>[number];

// One application to one of the organisation's listings, or null when there is no such
// application or it is someone else's. Cached for the request.
export const getApplication = cache(async (organisationId: string, id: string) => {
  if (!isUuid(id)) return null;
  const supabase = await getClient();
  const row = rowOf(
    await supabase
      .from("applications")
      .select(
        "id, status, status_reason, status_changed_at, created_at, cover_note, student_id, listing:listings!inner(id, title, status, places)",
      )
      .eq("id", id)
      .eq("listing.employer_id", organisationId)
      .maybeSingle(),
    "Reading an application",
  );
  if (!row) return null;

  const countWith = async (status: ApplicationStatus) => {
    const { count, error } = await supabase
      .from("applications")
      .select("id", { count: "exact", head: true })
      .eq("listing_id", row.listing.id)
      .eq("status", status);
    if (error) throw new DataError("Counting a listing's applications", error);
    return count ?? 0;
  };

  const [students, thread, placement, accepted, offered] = await Promise.all([
    getStudents([row.student_id]),
    supabase.from("message_threads").select("id").eq("application_id", row.id).maybeSingle(),
    // An accepted offer has a placement behind it.
    row.status === "accepted"
      ? supabase.from("placements").select("id, status").eq("application_id", row.id).maybeSingle()
      : null,
    countWith("accepted"),
    countWith("offered"),
  ]);

  const { student_id, ...application } = row;
  return {
    ...application,
    student: studentOr(students, student_id),
    threadId: rowOf(thread, "Reading an application's thread")?.id ?? null,
    placement: placement ? rowOf(placement, "Reading an application's placement") : null,
    // Where the listing's places stand: how many are taken, and how many offers are out.
    places: { total: row.listing.places, accepted, offered },
  };
});

export type Application = NonNullable<Awaited<ReturnType<typeof getApplication>>>;
