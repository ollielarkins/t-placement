import "server-only";
import type { Route } from "next";
import { cookies } from "next/headers";
import { forbidden, redirect } from "next/navigation";
import { cache } from "react";
import { DataError, rowOf, rowsOf } from "@/lib/errors";
import type { Database } from "@/lib/supabase/database.types";
import { isSignedOutSession, SIGNED_OUT_COOKIE } from "@/lib/supabase/cookies";
import { createClient } from "@/lib/supabase/server";
import { statusNoteOf } from "@/lib/organisations/notes";

// Who is asking, and what they belong to. Every page and every Server Action starts with
// one of the require… functions below. The database checks again on every query
// (row-level security), so these are for sending people to the right place, not the only
// line of defence.

export type UserRole = Database["public"]["Enums"]["user_role"];
export type MembershipRole = Database["public"]["Enums"]["membership_role"];
export type VerificationStatus = Database["public"]["Enums"]["verification_status"];

export type SessionUser = { id: string; email: string };

export type Organisation = {
  id: string;
  name: string;
  type: Database["public"]["Enums"]["organisation_type"];
  status: VerificationStatus;
  status_note: string | null;
  // When T-Placement last verified it, or null if it never has.
  verified_at: string | null;
};

// One Supabase client per page render. (`cache` only shares within a single render; a
// Server Action or Route Handler gets its own client each time it asks.)
export const getClient = cache(createClient);

// The signed-in person, from the session cookie. The token's signature is checked here;
// src/proxy.ts has already refreshed it if it was about to run out.
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const supabase = await getClient();
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims?.sub) return null;
  // A session that has been signed out stays signed out (see src/lib/supabase/cookies.ts).
  const signedOut = (await cookies()).get(SIGNED_OUT_COOKIE)?.value;
  if (isSignedOutSession(data.claims, signedOut)) return null;
  const email = typeof data.claims.email === "string" ? data.claims.email : "";
  return { id: data.claims.sub, email };
});

export const getProfile = cache(async () => {
  const user = await getSessionUser();
  if (!user) return null;
  const supabase = await getClient();
  const profile = rowOf(
    await supabase.from("profiles").select("id, role, full_name, preferred_name").eq("id", user.id).maybeSingle(),
    "Reading your profile",
  );
  if (!profile) throw new DataError("Reading your profile", { message: "no profile row for a signed-in user" });
  return profile;
});

// The organisation the person belongs to, and whether they are one of its admins.
// A person belongs to one organisation at most.
export const getMembership = cache(async (): Promise<{ role: MembershipRole; organisation: Organisation } | null> => {
  const user = await getSessionUser();
  if (!user) return null;
  const supabase = await getClient();
  const rows = rowsOf(
    await supabase
      .from("memberships")
      .select("role, organisation:organisations(id, name, type, status, verified_at, status_notes:organisation_status_notes(note))")
      .eq("user_id", user.id)
      .order("created_at")
      .limit(1),
    "Reading your organisation",
  );
  const row = rows[0];
  if (!row?.organisation) return null;
  const { status_notes, ...organisation } = row.organisation;
  return { role: row.role, organisation: { ...organisation, status_note: statusNoteOf({ status_notes }) } };
});

// Where someone belongs once signed in.
export function homeFor(role: UserRole | null, hasOrganisation: boolean): Route {
  if (role === "admin") return "/admin";
  if (role === "employer") return hasOrganisation ? "/employer" : "/get-started";
  if (role === null) return "/get-started";
  // Students, colleges and DfE: their parts of the site are not built yet.
  return "/coming-soon";
}

export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect("/sign-in");
  return user;
}

// For the employer area: a signed-in member of an employer organisation.
export async function requireEmployer() {
  const user = await requireUser();
  const [profile, membership] = await Promise.all([getProfile(), getMembership()]);
  const role = profile?.role ?? null;
  if (role !== "employer" || !membership || membership.organisation.type !== "employer") {
    redirect(homeFor(role, false));
  }
  return {
    user,
    profile: profile!,
    organisation: membership.organisation,
    isOrganisationAdmin: membership.role === "admin",
  };
}

// For the T-Placement admin area. Anyone else gets "You do not have access" (403).
export async function requireAdmin() {
  const user = await requireUser();
  const profile = await getProfile();
  if (profile?.role !== "admin") forbidden();
  return { user, profile };
}
