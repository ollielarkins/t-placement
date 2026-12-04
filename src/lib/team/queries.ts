import "server-only";
import { pageRange } from "@/lib/admin/paging";
import { getClient } from "@/lib/auth/session";
import { DataError, rowOf, rowsOf } from "@/lib/errors";

// What the team pages read. Every query runs as the signed-in person. The database returns
// an organisation's members to its own members and its invitations to its admins, and
// nothing to anyone else.

export const MEMBERS_PER_PAGE = 50;

// An organisation can have 100 invitations waiting at most (the database refuses more), so
// the whole list always fits on the page.
const INVITATIONS_LIMIT = 100;

// One page of the people in the organisation, in the order they joined, with the address
// each signs in with. Names alone cannot tell two people apart.
export async function listMembers(organisationId: string, page: number) {
  const supabase = await getClient();
  const { from, to } = pageRange(page, MEMBERS_PER_PAGE);
  const result = await supabase
    .rpc("organisation_members", { p_organisation_id: organisationId }, { count: "exact" })
    .order("joined_at")
    .order("user_id")
    .range(from, to);
  // Asking for a page past the end is not a fault: it is an empty page.
  if (result.error && result.error.code !== "PGRST103") throw new DataError("Reading the team", result.error);
  return { members: result.data ?? [], total: result.count ?? 0 };
}

export type TeamMember = Awaited<ReturnType<typeof listMembers>>["members"][number];

// One person in the organisation, or null when they are not in it.
export async function getMember(organisationId: string, userId: string): Promise<TeamMember | null> {
  const supabase = await getClient();
  return rowOf(
    await supabase.rpc("organisation_members", { p_organisation_id: organisationId }).eq("user_id", userId).maybeSingle(),
    "Reading a member of the team",
  );
}

// How many admins the organisation has, counting no further than two: enough to tell
// whether someone is its only one.
export async function adminsUpToTwo(organisationId: string): Promise<number> {
  const supabase = await getClient();
  const admins = rowsOf(
    await supabase
      .rpc("organisation_members", { p_organisation_id: organisationId })
      .select("user_id")
      .eq("role", "admin")
      .limit(2),
    "Counting the organisation's admins",
  );
  return admins.length;
}

// How many people are in the organisation, counting the person asking: 0, 1 or 2 (meaning
// "two or more"). Enough to tell whether anyone else is in it.
export async function peopleUpToTwo(organisationId: string): Promise<number> {
  const supabase = await getClient();
  const people = rowsOf(
    await supabase.rpc("organisation_members", { p_organisation_id: organisationId }).select("user_id").limit(2),
    "Counting the organisation's people",
  );
  return people.length;
}

const INVITATION_COLUMNS = "id, email, membership_role, token, expires_at, accepted_at, created_at";

// The invitations nobody has accepted yet, newest first. Ones that have run out are
// included: they count towards the limit until they are cancelled.
export async function listInvitations(organisationId: string) {
  const supabase = await getClient();
  return rowsOf(
    await supabase
      .from("invitations")
      .select(INVITATION_COLUMNS)
      .eq("organisation_id", organisationId)
      .is("accepted_at", null)
      .order("created_at", { ascending: false })
      .order("id")
      .limit(INVITATIONS_LIMIT),
    "Reading the invitations",
  );
}

export type TeamInvitation = Awaited<ReturnType<typeof listInvitations>>[number];

// One of this organisation's invitations, accepted or not. Null for an id that is not
// one of them, so another organisation's invitation looks the same as one that does not exist.
export async function getInvitation(organisationId: string, invitationId: string): Promise<TeamInvitation | null> {
  const supabase = await getClient();
  return rowOf(
    await supabase
      .from("invitations")
      .select(INVITATION_COLUMNS)
      .eq("id", invitationId)
      .eq("organisation_id", organisationId)
      .maybeSingle(),
    "Reading an invitation",
  );
}

// What an invitation link offers, read as the signed-in person who holds it, and whether
// it was sent to the address they sign in with. Null when the token is unknown, used,
// cancelled, replaced by a newer invitation or has run out: the database does not say
// which, and neither do we. It never returns the address the invitation was sent to.
export async function previewInvitation(token: string) {
  const supabase = await getClient();
  const rows = rowsOf(await supabase.rpc("invitation_preview", { p_token: token }), "Reading an invitation");
  return rows[0] ?? null;
}

// How many invitations "get started" lists. Nobody should have more than one or two, but
// anyone can invite any address, so the list is capped.
export const MY_INVITATIONS_LIMIT = 10;

// The invitations waiting for the address the person signs in with, newest first. Only
// ones that can still be used are returned. `more` says the list was cut short.
export async function listMyInvitations() {
  const supabase = await getClient();
  const rows = rowsOf(await supabase.rpc("my_invitations").limit(MY_INVITATIONS_LIMIT + 1), "Reading your invitations");
  return { invitations: rows.slice(0, MY_INVITATIONS_LIMIT), more: rows.length > MY_INVITATIONS_LIMIT };
}
