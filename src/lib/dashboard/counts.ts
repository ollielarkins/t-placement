import "server-only";
import { countApplicationsWaiting } from "@/lib/applications/queries";
import { getClient, type VerificationStatus } from "@/lib/auth/session";
import { checklistFor, nothingLeftToDo } from "@/lib/documents/checklist";
import { getVerification, listDocuments } from "@/lib/documents/queries";
import { DataError } from "@/lib/errors";
import { todayInLondon } from "@/lib/format";
import { countListings } from "@/lib/listings/queries";
import { HOURS_TO_CONFIRM, READY_TO_START } from "@/lib/placements/filters";
import { countPlacementsUnder } from "@/lib/placements/queries";
import type { DashboardCounts } from "./words";

// Everything the dashboard needs to know, asked for at once: a handful of counts, none of
// which reads the rows it counts, and where the organisation's checks stand.
//
// Each number that leads to a list is counted by the same function as that list's tab, so
// the two cannot disagree. Whether the checks are finished is worked out by the same
// function as the checks page, for the same reason.
export async function getDashboard(
  organisationId: string,
  options: { canInvite: boolean; status: VerificationStatus },
) {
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

  // Whether we have ever verified the organisation and, while it is waiting, whether it has
  // given us everything we ask for. Its documents are only read while it is waiting: that is
  // the one time the dashboard's words depend on them.
  const checks = async () => {
    const [verification, documents] = await Promise.all([
      getVerification(organisationId),
      options.status === "pending" ? listDocuments(organisationId) : [],
    ]);
    return {
      everVerified: Boolean(verification?.verified_at),
      checksSent:
        options.status === "pending" &&
        nothingLeftToDo(checklistFor(verification?.employer ?? null, documents, todayInLondon())),
    };
  };

  const [applications, readyToStart, hoursToConfirm, liveListings, listings, memberCount, invitationCount, checked] =
    await Promise.all([
      countApplicationsWaiting(organisationId),
      countPlacementsUnder(organisationId, READY_TO_START),
      countPlacementsUnder(organisationId, HOURS_TO_CONFIRM),
      countListings(organisationId, "live"),
      countListings(organisationId),
      members(),
      invitations(),
      checks(),
    ]);

  const counts: DashboardCounts = {
    newApplications: applications.applied,
    offersOut: applications.offered,
    readyToStart,
    hoursToConfirm,
    liveListings,
  };
  return { counts, listings, members: memberCount, invitations: invitationCount, ...checked };
}
