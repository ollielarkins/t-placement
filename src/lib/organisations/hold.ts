import type { Organisation } from "@/lib/auth/session";

// An organisation "on hold": T-Placement has suspended it, or an employer it had verified is
// now rejected or waiting to be checked again; a college or the DfE whose status is anything
// but verified (T-Placement sets those up verified). While an organisation is on hold its
// people cannot change anything that students read: the organisation's details, its
// published listings and their own names. The database refuses each of these; the pages say
// so first, in the database's words. An employer that has never been verified is not on hold:
// no student reads anything of it yet.
export function isOnHold(organisation: Pick<Organisation, "type" | "status" | "verified_at">): boolean {
  if (organisation.status === "verified") return false;
  if (organisation.type !== "employer") return true;
  return organisation.status === "suspended" || organisation.verified_at !== null;
}

export const ON_HOLD_DETAILS = "Your organisation's details cannot be changed while it is not verified. Contact T-Placement.";
export const ON_HOLD_LISTINGS = "Your listings cannot be changed while your organisation is not verified. Contact T-Placement.";
export const ON_HOLD_NAME = "You cannot change your name while your organisation is not verified. Contact T-Placement.";
