import "server-only";
import { getClient } from "@/lib/auth/session";
import { DataError, rowOf, rowsOf } from "@/lib/errors";
import { assembleConcerns, distinct, type Concern } from "./concerns";
import type { VerificationStatus } from "./decisions";
import { pageRange } from "./paging";
import { statusNoteOf } from "@/lib/organisations/notes";

// What T-Placement's own pages read. Every query runs as the signed-in admin: row-level
// security lets an admin read every organisation, document, placement and report, and
// returns nothing at all to anyone else.

export const EMPLOYERS_PER_PAGE = 25;
export const CONCERNS_PER_PAGE = 25;

const STATUSES: VerificationStatus[] = ["pending", "verified", "rejected", "suspended"];

// How many employers there are in each status, for the tabs above the queue.
export async function countEmployers(): Promise<Record<VerificationStatus, number>> {
  const supabase = await getClient();
  const counts = await Promise.all(
    STATUSES.map(async (status) => {
      const { count, error } = await supabase
        .from("organisations")
        .select("id", { count: "exact", head: true })
        .eq("type", "employer")
        .eq("status", status);
      if (error) throw new DataError("Counting employers", error);
      return [status, count ?? 0] as const;
    }),
  );
  return Object.fromEntries(counts) as Record<VerificationStatus, number>;
}

// One page of the employers in a status, each with the few facts the queue shows.
// Waiting employers come oldest first, so the one that has waited longest is at the top.
// The others come with the most recent decision or change first.
export async function listEmployers(status: VerificationStatus, page: number) {
  const supabase = await getClient();
  const { from, to } = pageRange(page, EMPLOYERS_PER_PAGE);
  const order =
    status === "pending"
      ? ({ column: "created_at", ascending: true } as const)
      : status === "verified"
        ? ({ column: "verified_at", ascending: false } as const)
        : ({ column: "updated_at", ascending: false } as const);
  const result = await supabase
    .from("organisations")
    .select(
      "id, name, town, created_at, employer:employers(companies_house_number, charity_number, safeguarding_lead_name, safeguarding_lead_email), documents(kind, expires_on, checked_at)",
      { count: "exact" },
    )
    .eq("type", "employer")
    .eq("status", status)
    // Only the two kinds of document that count towards being verified.
    .in("documents.kind", ["insurance", "risk_assessment"])
    .order(order.column, { ascending: order.ascending })
    .order("id")
    .range(from, to);
  // Asking for a page past the end is not a fault: it is an empty page.
  if (result.error && result.error.code !== "PGRST103") throw new DataError("Reading the employers to check", result.error);
  return { employers: result.data ?? [], total: result.count ?? 0 };
}

export type QueueEmployer = Awaited<ReturnType<typeof listEmployers>>["employers"][number];

// Everything about one employer that the decision needs. Null for an id that is not an
// employer's. The two updated_at values come from the same read as the details, so they
// are the versions of exactly what the page shows (see src/lib/admin/verify.ts).
export async function getEmployer(organisationId: string) {
  const supabase = await getClient();
  const row = rowOf(
    await supabase
      .from("organisations")
      .select(
        "id, name, status, verified_at, created_at, updated_at, address_line1, address_line2, town, postcode, region, website, status_notes:organisation_status_notes(note), employer:employers(updated_at, sector, size_band, companies_house_number, charity_number, safeguarding_lead_name, safeguarding_lead_email, safeguarding_lead_phone)",
      )
      .eq("id", organisationId)
      .eq("type", "employer")
      .maybeSingle(),
    "Reading an employer",
  );
  if (!row) return null;
  const { status_notes, ...organisation } = row;
  return { ...organisation, status_note: statusNoteOf({ status_notes }) };
}

export type AdminEmployer = NonNullable<Awaited<ReturnType<typeof getEmployer>>>;

// The people in the organisation, with the address each signs in with.
export async function listMembers(organisationId: string) {
  const supabase = await getClient();
  return rowsOf(
    await supabase.rpc("organisation_members", { p_organisation_id: organisationId }),
    "Reading an employer's members",
  );
}

// How many of the employer's listings students can see now. Rejecting or suspending the
// employer pauses them.
export async function countLiveListings(organisationId: string): Promise<number> {
  const supabase = await getClient();
  const { count, error } = await supabase
    .from("listings")
    .select("id", { count: "exact", head: true })
    .eq("employer_id", organisationId)
    .eq("status", "live");
  if (error) throw new DataError("Counting an employer's live listings", error);
  return count ?? 0;
}

// How many of an employer's live and paused listings its page shows.
export const EMPLOYER_LISTINGS_SHOWN = 50;

// An employer's live and paused listings, the most recently published first, each with
// whether T-Placement paused it, and how many there are in all.
export async function listEmployerListings(organisationId: string) {
  const supabase = await getClient();
  const { data, count, error } = await supabase
    .from("listings")
    .select("id, title, status, published_at, tplacement_pause:listing_pauses(paused_at)", { count: "exact" })
    .eq("employer_id", organisationId)
    .in("status", ["live", "paused"])
    .order("published_at", { ascending: false, nullsFirst: false })
    .order("id")
    .limit(EMPLOYER_LISTINGS_SHOWN);
  if (error) throw new DataError("Reading an employer's listings", error);
  return {
    listings: (data ?? []).map(({ tplacement_pause, ...listing }) => ({
      ...listing,
      pausedByTplacement: listing.status === "paused" && tplacement_pause !== null,
    })),
    total: count ?? 0,
  };
}

export type EmployerListing = Awaited<ReturnType<typeof listEmployerListings>>["listings"][number];

// One page of concerns, newest first, with the names of who and what each is about.
export async function listConcerns(page: number): Promise<{ concerns: Concern[]; total: number }> {
  const supabase = await getClient();
  const { from, to } = pageRange(page, CONCERNS_PER_PAGE);
  // Concerns are read through the database function concerns(), never the table: it returns
  // the rows this admin may read, which are all but those about themselves. PostgREST can
  // only order a function's rows by columns that are selected, and gives no planned count
  // for a function, so the count is exact.
  const reports = await supabase
    .rpc("concerns", {}, { count: "exact" })
    .select("id, category, body, status, created_at, raised_by, about_user_id, placement_id, listing_id, handled_by, handled_at")
    .order("created_at", { ascending: false })
    .order("id")
    .range(from, to);
  if (reports.error && reports.error.code !== "PGRST103") throw new DataError("Reading concerns", reports.error);
  const rows = reports.data ?? [];
  const total = reports.count ?? 0;
  if (rows.length === 0) return { concerns: [], total };

  // The rows the concerns point to: one query per table, never one per concern.
  const [placements, listings] = await Promise.all([
    readByIds(distinct(rows.map((row) => row.placement_id)), "Reading the placements concerns are about", (ids) =>
      supabase.from("placements").select("id, role_title, student_id, employer_id, invited_employer_name").in("id", ids),
    ),
    readByIds(distinct(rows.map((row) => row.listing_id)), "Reading the listings concerns are about", (ids) =>
      supabase.from("listings").select("id, title, employer_id").in("id", ids),
    ),
  ]);
  const [organisations, profiles] = await Promise.all([
    readByIds(
      distinct([...placements.map((row) => row.employer_id), ...listings.map((row) => row.employer_id)]),
      "Reading the employers concerns are about",
      (ids) => supabase.from("organisations").select("id, name").in("id", ids),
    ),
    readByIds(
      distinct([
        ...rows.map((row) => row.raised_by),
        ...rows.map((row) => row.about_user_id),
        ...rows.map((row) => row.handled_by),
        ...placements.map((row) => row.student_id),
      ]),
      "Reading the people concerns are about",
      (ids) => supabase.from("profiles").select("id, full_name, role").in("id", ids),
    ),
  ]);

  return { concerns: assembleConcerns(rows, { placements, listings, organisations, profiles }), total };
}

// Runs a query for a list of ids, or skips it when the list is empty.
async function readByIds<Row>(
  ids: string[],
  what: string,
  query: (ids: string[]) => PromiseLike<{ data: Row[] | null; error: { code?: string; message?: string } | null }>,
): Promise<Row[]> {
  if (ids.length === 0) return [];
  return rowsOf(await query(ids), what) as Row[];
}
