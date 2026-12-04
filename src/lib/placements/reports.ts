import "server-only";
import { getClient } from "@/lib/auth/session";
import { rowOf } from "@/lib/errors";
import { isUuid } from "@/lib/listings/ids";

// Concerns raised about a placement.
//
// The database lets a person read back the reports they raised themselves, and nobody
// else's: not their colleagues' and not the student's. T-Placement and the staff of the
// student's college read them on their own screens. Nobody reads the reports table itself:
// reports are read through the database function concerns(), which returns only the rows
// the caller may read (so that nobody can count the concerns kept from them).

// A report this person sent about this placement, or null when there is no such report
// (or it is someone else's). Used to confirm that a report really was received: the
// confirmation is read from the database, not taken from the address.
export async function getOwnReport(placementId: string, reporterId: string, reportId: unknown) {
  if (!isUuid(reportId)) return null;
  const supabase = await getClient();
  return rowOf(
    await supabase
      .rpc("concerns")
      .select("id, category, body, created_at")
      .eq("id", reportId)
      .eq("placement_id", placementId)
      .eq("raised_by", reporterId)
      .maybeSingle(),
    "Reading a report",
  );
}

export type OwnReport = NonNullable<Awaited<ReturnType<typeof getOwnReport>>>;
