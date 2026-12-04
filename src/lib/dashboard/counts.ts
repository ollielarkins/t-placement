import "server-only";
import { countApplications } from "@/lib/applications/queries";
import { getClient } from "@/lib/auth/session";
import { DataError, rowOf } from "@/lib/errors";
import { countListings } from "@/lib/listings/queries";
import { HOURS_TO_CONFIRM, READY_TO_START } from "@/lib/placements/filters";
import { countPlacementsUnder } from "@/lib/placements/queries";
import type { DashboardCounts } from "./words";

// Everything the dashboard needs to know, asked for at once: a handful of counts, none of
// which reads the rows it counts.
//
// Each number that leads to a list is counted by the same function as that list's tab, so
// the two cannot disagree.
export async function getDashboard(organisationId: string, options: { canInvite: boolean }) {
  const supabase = await getClient();

  const members = async () => {
    const { count, error } = await supabase
      .from("memberships")
      .select("user_id", { count: "exact", head: true })
      .eq("organisation_id", organisationId);
    if (error) throw new DataError("Counting the organisation's members", error);
    return count ?? 0;
  };

  // Invitations sent and not yet taken up. Only an organisation's admins can read them.
  const invitations = async () => {
    if (!options.canInvite) return 0;
    const { count, error } = await supabase
      .from("invitations")
      .select("id", { count: "exact", head: true })
      .eq("organisation_id", organisationId)
      .is("accepted_at", null)
      .gt("expires_at", new Date().toISOString());
    if (error) throw new DataError("Counting invitations", error);
    return count ?? 0;
  };

  const everVerified = async () => {
    const row = rowOf(
      await supabase.from("organisations").select("verified_at").eq("id", organisationId).maybeSingle(),
      "Reading when the organisation was verified",
    );
    return Boolean(row?.verified_at);
  };

  const [newApplications, offersOut, readyToStart, hoursToConfirm, liveListings, listings, memberCount, invitationCount, verifiedOnce] =
    await Promise.all([
      countApplications({ organisationId }, "applied"),
      countApplications({ organisationId }, "offered"),
      countPlacementsUnder(organisationId, READY_TO_START),
      countPlacementsUnder(organisationId, HOURS_TO_CONFIRM),
      countListings(organisationId, "live"),
      countListings(organisationId),
      members(),
      invitations(),
      everVerified(),
    ]);

  const counts: DashboardCounts = { newApplications, offersOut, readyToStart, hoursToConfirm, liveListings };
  return { counts, listings, members: memberCount, invitations: invitationCount, everVerified: verifiedOnce };
}
