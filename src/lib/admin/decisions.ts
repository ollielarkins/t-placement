import type { Database } from "@/lib/supabase/database.types";

// The decisions T-Placement's admins make about an employer, and when each makes sense.

export type VerificationStatus = Database["public"]["Enums"]["verification_status"];

export type Decision = "verify" | "reject" | "suspend";

// The status each decision leads to.
export const DECISION_STATUS: Record<Decision, VerificationStatus> = {
  verify: "verified",
  reject: "rejected",
  suspend: "suspended",
};

// What can be decided from each status:
//   waiting       verify it, or reject it with a reason
//   not verified  verify it after all (the employer can also ask to be checked again,
//                 which moves it back to waiting)
//   verified      suspend it
//   suspended     verify it again, which lifts the suspension
// The database would accept any move. These are the ones the pages offer, so that "reject"
// always means "we could not verify you" and "suspend" always means "you were verified and
// we have stopped that".
const DECISIONS: Record<VerificationStatus, readonly Decision[]> = {
  pending: ["verify", "reject"],
  rejected: ["verify"],
  verified: ["suspend"],
  suspended: ["verify"],
};

export function decisionsFor(status: VerificationStatus): readonly Decision[] {
  return DECISIONS[status];
}

export function canDecide(status: VerificationStatus, decision: Decision): boolean {
  return DECISIONS[status].includes(decision);
}

const STATUSES = Object.keys(DECISIONS) as VerificationStatus[];

// A status that arrived in a form or an address, or null when it is not one.
export function statusFrom(value: unknown): VerificationStatus | null {
  return typeof value === "string" && (STATUSES as string[]).includes(value) ? (value as VerificationStatus) : null;
}

export const STATUS_CHANGED = "This employer's status changed after you opened this page. Check it again.";

// What happens to an employer's live listings when it is rejected or suspended: the
// database pauses them. Said before the admin confirms.
export function listingsWarning(liveListings: number): string {
  if (liveListings === 0) return "It has no live listings at the moment.";
  if (liveListings === 1) return "Its 1 live listing will be paused, so students will no longer see it.";
  return `Its ${liveListings} live listings will be paused, so students will no longer see them.`;
}
