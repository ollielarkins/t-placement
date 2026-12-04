import "server-only";
import { getMembership, getProfile } from "@/lib/auth/session";
import { rowOf, rowsOf } from "@/lib/errors";
import type { ServerClient } from "@/lib/supabase/server";
import { idsToLookUp, type Known, type Viewer } from "./describe";

// What the notifications page and its actions read. Every query runs as the signed-in
// person: the database returns a person's own notifications and nobody else's, and the
// names looked up for them are only of things that person can see.

export const NOTIFICATIONS_LIMIT = 100;

const COLUMNS = "id, kind, payload, read_at, created_at";

// The person's newest notifications, newest first, and whether there are older ones that
// are left out.
export async function listNotifications(supabase: ServerClient, userId: string) {
  const rows = rowsOf(
    await supabase
      .from("notifications")
      .select(COLUMNS)
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(NOTIFICATIONS_LIMIT + 1),
    "Reading your notifications",
  );
  return { notifications: rows.slice(0, NOTIFICATIONS_LIMIT), more: rows.length > NOTIFICATIONS_LIMIT };
}

export type StoredNotification = Awaited<ReturnType<typeof listNotifications>>["notifications"][number];

// One of the person's own notifications, or null when there is none with this id.
export async function getNotification(supabase: ServerClient, userId: string, id: string): Promise<StoredNotification | null> {
  return rowOf(
    await supabase.from("notifications").select(COLUMNS).eq("id", id).eq("user_id", userId).maybeSingle(),
    "Reading a notification",
  );
}

// Who is looking: the kind of account and, for an employer's member, which employer.
export async function getViewer(): Promise<Viewer> {
  const [profile, membership] = await Promise.all([getProfile(), getMembership()]);
  return {
    role: profile?.role ?? null,
    employerId: membership?.organisation.type === "employer" ? membership.organisation.id : null,
  };
}

// Names are a help, not a need. If one of the lookups fails the notifications are still
// shown, worded without the names it would have given and without links to those things.
function found<Row>(result: { data: Row[] | null; error: { code?: string; message?: string } | null }, what: string): Row[] {
  if (result.error) {
    console.error(`Could not look up ${what} for notifications`, { code: result.error.code, message: result.error.message });
    return [];
  }
  return result.data ?? [];
}

// Looks up the things these notifications are about: at most one query for each kind of
// thing, whatever the number of notifications. A thing the person cannot see (it has
// gone, or it is not theirs any more) is simply not returned.
export async function lookUp(supabase: ServerClient, payloads: readonly unknown[]): Promise<Known> {
  const ids = idsToLookUp(payloads);
  const nothing = { data: [], error: null };
  const [listings, applications, placements, organisations] = await Promise.all([
    ids.listings.length > 0 ? supabase.from("listings").select("id, title, employer_id").in("id", ids.listings) : nothing,
    ids.applications.length > 0
      ? supabase.from("applications").select("id, listing:listings(title)").in("id", ids.applications)
      : nothing,
    ids.placements.length > 0 ? supabase.from("placements").select("id, role_title").in("id", ids.placements) : nothing,
    ids.organisations.length > 0 ? supabase.from("organisations").select("id, name, type").in("id", ids.organisations) : nothing,
  ]);
  return {
    listings: new Map(found(listings, "listings").map((row) => [row.id, { title: row.title, employerId: row.employer_id }])),
    applications: new Map(found(applications, "applications").map((row) => [row.id, { listingTitle: row.listing?.title ?? null }])),
    placements: new Map(found(placements, "placements").map((row) => [row.id, { roleTitle: row.role_title }])),
    organisations: new Map(found(organisations, "organisations").map((row) => [row.id, { name: row.name, type: row.type }])),
  };
}
