import "server-only";
import { cache } from "react";
import { getClient } from "@/lib/auth/session";
import { DataError, rowOf, rowsOf } from "@/lib/errors";
import { isUuid } from "@/lib/listings/ids";
import { getListingTitles } from "@/lib/listings/queries";
import { everyRow, untilEmpty } from "@/lib/placements/every-row";
import { type ApplicationFilter, type ApplicationStatus } from "./filters";
import { countByStatus, groupsOf, newestPage, totalOf } from "./merge";
import { getStudents, studentOr } from "./students";

// Reading applications for the employer's screens.
//
// Row-level security already limits an employer to applications for its own listings. The
// organisation is named in every query all the same, so that what a page shows never
// depends on that one rule alone.
//
// An application has no organisation of its own, only a listing. Every question here
// therefore starts from the organisation's listings, or names the listings or the
// applications by their ids: see getListingTitles in src/lib/listings/queries.ts for why
// that matters.
//
// The database checks its access rules on each application it looks at, which is the dear
// part of every question here. It does so before it looks at the status, and it cannot add
// applications up by status in one go. So the list and its tabs are not asked for
// separately, tab by tab: the organisation's applications are read once, with only what is
// needed to count and order them, and the counting and ordering are done here.

type Scope = { organisationId: string; listingId?: string };

// As many rows as the API hands back for one request, as it is set up.
const ROWS_A_REQUEST = 1000;

// Every application to the organisation's listings, or to one of them: its status and when
// it was made, and no more. Read once for a request, however many times it is asked for.
const everyApplication = cache(async (organisationId: string, listingId: string | null) => {
  const supabase = await getClient();
  const listingIds = listingId ? [listingId] : (await getListingTitles(organisationId)).map((listing) => listing.id);
  const groups = await Promise.all(
    groupsOf(listingIds).map((ids) =>
      untilEmpty(async (lastId) => {
        let query = supabase
          .from("applications")
          // The listing is joined only to check whose it is; nothing of it is read.
          .select("id, status, created_at, listings!inner()")
          .in("listing_id", ids)
          .eq("listings.employer_id", organisationId);
        if (lastId !== null) query = query.gt("id", lastId);
        const { data, error } = await query.order("id").limit(ROWS_A_REQUEST);
        if (error) throw new DataError("Reading the organisation's applications", error);
        return data;
      }),
    ),
  );
  return groups.flat();
});

// How many applications there are in each status: for one listing when the scope names
// one, otherwise for all of the organisation's listings.
export async function countApplicationsByStatus(scope: Scope): Promise<Record<ApplicationStatus, number>> {
  return countByStatus(await everyApplication(scope.organisationId, scope.listingId ?? null));
}

// The two numbers the dashboard shows: applications waiting for the employer's answer, and
// offers waiting for the student's. They are the numbers on the tabs the dashboard leads to.
//
// The dashboard needs nothing else about applications, so here the database does the
// counting, listing by listing, in one request, and the counts are added up.
export async function countApplicationsWaiting(organisationId: string): Promise<{ applied: number; offered: number }> {
  const supabase = await getClient();
  const listings = await everyRow(async (lastId) => {
    let query = supabase
      .from("listings")
      .select("id, applied:applications(count), offered:applications(count)", lastId === null ? { count: "exact" } : undefined)
      .eq("employer_id", organisationId)
      .eq("applied.status", "applied")
      .eq("offered.status", "offered");
    if (lastId !== null) query = query.gt("id", lastId);
    const { data, count, error } = await query.order("id").limit(ROWS_A_REQUEST);
    if (error) throw new DataError("Counting the applications that are waiting", error);
    return { rows: data, count };
  });
  return {
    applied: totalOf(listings.map((listing) => listing.applied)),
    offered: totalOf(listings.map((listing) => listing.offered)),
  };
}

// One page of applications, newest first, each with what the employer may know about the
// student.
export async function listApplications(scope: Scope, options: { status: ApplicationFilter; from: number; to: number }) {
  const every = await everyApplication(scope.organisationId, scope.listingId ?? null);
  const wanted = options.status === "all" ? every : every.filter((application) => application.status === options.status);
  const page = newestPage(wanted, options.from, options.to);
  if (page.length === 0) return [];

  // The page's applications in full. They come back in no particular order.
  const supabase = await getClient();
  const rows = rowsOf(
    await supabase
      .from("applications")
      .select("id, status, created_at, student_id, listing:listings!inner(id, title)")
      .in(
        "id",
        page.map((application) => application.id),
      )
      .eq("listing.employer_id", scope.organisationId),
    "Reading applications",
  );
  const byId = new Map(rows.map((row) => [row.id, row]));
  const shown = page.flatMap((application) => {
    const row = byId.get(application.id);
    return row ? [row] : [];
  });

  const students = await getStudents(shown.map((row) => row.student_id));
  return shown.map(({ student_id, ...application }) => ({ ...application, student: studentOr(students, student_id) }));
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
    // An accepted offer has a placement behind it. So may a withdrawn application: the
    // student accepted, then the placement did not go ahead.
    row.status === "accepted" || row.status === "withdrawn"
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
