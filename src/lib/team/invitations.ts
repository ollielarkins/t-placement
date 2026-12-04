import { formatDateTime } from "@/lib/format";
import type { Database } from "@/lib/supabase/database.types";

// Invitations to join an organisation. No email is sent yet, so the person who invites
// someone is given a link to pass on. These are the small pure parts: the link, whether an
// invitation can still be used, and the words that go with it.

// The address someone opens to use an invitation. The token is the secret part.
export function invitationLink(origin: string, token: string): string {
  return `${origin}/invite?token=${encodeURIComponent(token)}`;
}

// The database accepts an invitation up to and including the moment it runs out.
export function hasExpired(expiresAt: string, now: Date = new Date()): boolean {
  const end = new Date(expiresAt).getTime();
  return Number.isNaN(end) || end < now.getTime();
}

// What to do with the link, said plainly: who it is for and how long it lasts.
export function sendInstruction(email: string, expiresAt: string): string {
  return `Send this link to ${email}. It works once, only for that email address, until ${formatDateTime(expiresAt)}.`;
}

// Only a verified organisation can invite anyone: the database refuses the rest. Why the team
// page has no form to invite someone, or null when it has one.
export function whyCannotInvite(status: Database["public"]["Enums"]["verification_status"]): string | null {
  switch (status) {
    case "verified":
      return null;
    case "suspended":
      return "You cannot invite anyone while your organisation is suspended.";
    case "pending":
    case "rejected":
      return "You can invite colleagues once your organisation is verified.";
  }
}
