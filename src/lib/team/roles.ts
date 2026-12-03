import type { Database } from "@/lib/supabase/database.types";

// The two roles someone can have in an organisation, and what each is for.

export type MembershipRole = Database["public"]["Enums"]["membership_role"];

// Members first: it is the role most people are given.
export const ROLES: readonly MembershipRole[] = ["member", "admin"];

// What each role can do, in the words shown beside the choice. The database holds the
// rules: any member works with listings, applications, placements and messages, and only
// admins change who is in the organisation and what T-Placement knows about it.
export const ROLE_HINTS: Record<MembershipRole, string> = {
  member: "Can manage listings, applications, placements and messages.",
  admin:
    "Can do everything a member can. Can also invite and remove people, change roles, and change your organisation's details and documents.",
};

// A role that arrived in a form, or null when it is not one.
export function roleFrom(value: unknown): MembershipRole | null {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value) ? (value as MembershipRole) : null;
}
