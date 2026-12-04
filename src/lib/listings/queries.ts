import "server-only";
import { cache } from "react";
import { getClient } from "@/lib/auth/session";
import { DataError, rowOf, rowsOf } from "@/lib/errors";
import { everyRow } from "@/lib/placements/every-row";
import { LISTING_STATUSES, type ListingStatus } from "./filters";
import { isUuid } from "./ids";

// Reading listings for the employer's own screens.
//
// Every query here names the organisation. Row-level security is not enough on its own for
// listings: any signed-in person may read a live listing of a verified employer (students
// have to), so without the organisation in the question one employer could open another's
// listing page.

// The 15 routes T Levels sit within, for the dropdown on the listing form.
export const getRoutes = cache(async () => {
  const supabase = await getClient();
  return rowsOf(await supabase.from("routes").select("id, name").order("name"), "Reading the routes");
});

// One of the organisation's listings with its application counts, or null when there is no
// such listing or it belongs to someone else. Cached for the request, because a page and its
// title both ask.
export const getListing = cache(async (organisationId: string, id: string) => {
  if (!isUuid(id)) return null;
  const supabase = await getClient();
  const row = rowOf(
    await supabase
      .from("listings")
      .select(
        "id, title, description, route_id, subjects, remote_mode, address_line1, town, postcode, region, places, hours_total, start_date, end_date, pattern, closing_date, status, closed_because_full, published_at, created_at, updated_at, route:routes(name), tplacement_pause:listing_pauses(paused_at), all_applications:applications(count), new_applications:applications(count), offered_applications:applications(count), accepted_applications:applications(count)",
      )
      .eq("id", id)
      .eq("employer_id", organisationId)
      .eq("new_applications.status", "applied")
      .eq("offered_applications.status", "offered")
      .eq("accepted_applications.status", "accepted")
      .maybeSingle(),
    "Reading a listing",
  );
  if (!row) return null;
  const { all_applications, new_applications, offered_applications, accepted_applications, tplacement_pause, ...listing } = row;
  return {
    ...listing,
    // T-Placement paused it, and only T-Placement can make it live again.
    pausedByTplacement: listing.status === "paused" && tplacement_pause !== null,
    // T-Placement's pause stands: the listing is paused by T-Placement, or it was and has
    // since closed because every place was taken. If a place comes free it reopens paused,
    // and still only T-Placement can make it live again. The pause goes when T-Placement
    // makes the listing live or it is closed for good.
    heldByTplacement: tplacement_pause !== null,
    applications: {
      total: countOf(all_applications),
      fresh: countOf(new_applications),
      offered: countOf(offered_applications),
      accepted: countOf(accepted_applications),
    },
  };
});

export type Listing = NonNullable<Awaited<ReturnType<typeof getListing>>>;

// How many listings the organisation has in each status, for the tabs.
export async function countListingsByStatus(organisationId: string): Promise<Record<ListingStatus, number>> {
  const counts = await Promise.all(
    LISTING_STATUSES.map(async (status) => [status, await countListings(organisationId, status)] as const),
  );
  return Object.fromEntries(counts) as Record<ListingStatus, number>;
}

// How many listings the organisation has in one status, or altogether when none is given.
// The tabs and the dashboard both count with this.
export async function countListings(organisationId: string, status?: ListingStatus): Promise<number> {
  const supabase = await getClient();
  let query = supabase.from("listings").select("id", { count: "exact", head: true }).eq("employer_id", organisationId);
  if (status) query = query.eq("status", status);
  const { count, error } = await query;
  if (error) throw new DataError("Counting listings", error);
  return count ?? 0;
}

// One page of the organisation's listings, newest first, each with how many applications
// it has and how many of those are new.
export async function listListings(organisationId: string, options: { status?: ListingStatus; from: number; to: number }) {
  const supabase = await getClient();
  let query = supabase
    .from("listings")
    .select(
      "id, title, status, places, start_date, end_date, closing_date, tplacement_pause:listing_pauses(paused_at), all_applications:applications(count), new_applications:applications(count)",
    )
    .eq("employer_id", organisationId)
    .eq("new_applications.status", "applied");
  if (options.status) query = query.eq("status", options.status);
  const rows = rowsOf(
    await query.order("created_at", { ascending: false }).order("id").range(options.from, options.to),
    "Reading listings",
  );
  return rows.map(({ all_applications, new_applications, tplacement_pause, ...listing }) => ({
    ...listing,
    pausedByTplacement: listing.status === "paused" && tplacement_pause !== null,
    applications: { total: countOf(all_applications), fresh: countOf(new_applications) },
  }));
}

export type ListingSummary = Awaited<ReturnType<typeof listListings>>[number];

// As many rows as the API hands back for one request, as it is set up.
const ROWS_A_REQUEST = 1000;

// Every listing the organisation has, in any status: its id and its title. Cached for the
// request, because several questions on one page start from it.
//
// Applications and their messages have no organisation of their own: they belong to a
// listing. The quick way to ask for an organisation's applications is therefore by its
// listings' ids, which the database has an index for. Naming the organisation through the
// listing inside the question instead ("applications whose listing is ours") looks the
// same and is not: the API then reads every application in the country and checks each one
// against the access rules before it looks at the listing.
export const getListingTitles = cache(async (organisationId: string): Promise<{ id: string; title: string }[]> => {
  const supabase = await getClient();
  return everyRow(async (lastId) => {
    let query = supabase
      .from("listings")
      .select("id, title", lastId === null ? { count: "exact" } : undefined)
      .eq("employer_id", organisationId);
    if (lastId !== null) query = query.gt("id", lastId);
    const { data, count, error } = await query.order("id").limit(ROWS_A_REQUEST);
    if (error) throw new DataError("Reading the organisation's listings", error);
    return { rows: data, count };
  });
});

// A count asked for alongside a row comes back as [{ count: 3 }].
function countOf(embedded: { count: number }[] | null | undefined): number {
  return embedded?.[0]?.count ?? 0;
}
