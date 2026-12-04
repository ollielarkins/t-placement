import type { Route } from "next";
import { isUuid } from "@/lib/documents/files";
import { MEMBERSHIP_ROLE_IN_A_SENTENCE, USER_ROLE_IN_A_SENTENCE } from "@/lib/labels";
import type { Database } from "@/lib/supabase/database.types";

// Joining an organisation with an invitation: the small pure parts. What an invitation
// offers in words, where someone goes once they have joined, and what to say when the
// database refuses.

type Enums = Database["public"]["Enums"];

// What an invitation offers, as the database describes it (invitation_preview and
// my_invitations). A college's invitation to one of its students has no membership role.
export type Offer = {
  organisation_name: string;
  organisation_type: Enums["organisation_type"];
  user_role: Enums["user_role"];
  membership_role: Enums["membership_role"] | null;
  expires_at: string;
};

// The token from an invitation link's address or from a form. Null when there is none or
// it is not shaped like one, which is treated exactly like a token nobody has ever issued.
export function tokenFrom(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const token = value.trim().toLowerCase();
  return isUuid(token) ? token : null;
}

// "a member", "an admin" or, for a college's invitation to a student, "a student".
export function joiningAs(offer: Pick<Offer, "user_role" | "membership_role">): string {
  if (offer.user_role === "student" || !offer.membership_role) return "a student";
  return MEMBERSHIP_ROLE_IN_A_SENTENCE[offer.membership_role];
}

// "Join Test Engineering Ltd as a member".
export function offerTitle(offer: Pick<Offer, "organisation_name" | "user_role" | "membership_role">): string {
  return `Join ${offer.organisation_name} as ${joiningAs(offer)}`;
}

// Where someone lands once they have joined. Employers have their pages; the pages for
// colleges, students and the Department for Education are not built yet.
export function afterJoining(role: Enums["user_role"]): Route {
  return role === "employer" ? "/employer?notice=organisation-joined" : "/coming-soon";
}

// The line under the title of "get started" when invitations are waiting. `shown` is how
// many are listed; `more` means there are others that the page leaves out.
export function waitingLead(shown: number, more: boolean): string {
  const rest = "join it. Do not set the organisation up a second time.";
  if (shown === 1 && !more) return `You have an invitation waiting. If it is from the organisation you work for, ${rest}`;
  const howMany = more ? `more than ${shown}` : String(shown);
  return `You have ${howMany} invitations waiting. If one is from the organisation you work for, ${rest}`;
}

// The invitation page for a token. With no token it says the link cannot be used.
export function inviteHref(token: string | null): Route {
  return (token ? `/invite?token=${token}` : "/invite") as Route;
}

// Said for any link that cannot be used, whatever the reason: one plain message with no
// detail, so a link tells a stranger nothing about who was invited where.
export const LINK_DOES_NOT_WORK = {
  title: "This invitation cannot be used",
  body: "The link may have been used already, cancelled or replaced by a newer one, or it may have run out. Ask the person who invited you to send a new one.",
};

// Two of the database's refusals mean the page the person pressed "Join" on is out of
// date: the invitation has gone, or it was never theirs. The invitation page says each of
// those properly, so the person is sent there rather than shown a message beside a button
// that can no longer work.
const INVITATION_PAGE_SAYS_IT: readonly string[] = [
  "This invitation is invalid or has expired.",
  "This invitation was sent to a different email address.",
];

export function invitationPageExplains(message: string): boolean {
  return INVITATION_PAGE_SAYS_IT.includes(message);
}

// What to do next, for the refusals that are about the person's account. The database's
// sentence comes first and ours follows it. A message that is not listed here is shown as
// it is.
const WHAT_TO_DO: ReadonlyArray<readonly [starts: string, advice: string]> = [
  [
    "You already belong to another organisation.",
    "You can belong to one organisation at a time. Ask an admin of your organisation to remove you first, or ask to be invited at a different email address.",
  ],
  ["This account is already set up as", "It cannot join this organisation. Ask to be invited at a different email address."],
];

// The database names the kind of account by its own word for it: "college", "dfe", and
// "admin" for T-Placement's own staff, which on an invitation to join as an admin would
// read as something else. That sentence is said again here in the words the rest of the
// site uses. A word that is not a kind of account is left as it came.
const SET_UP_AS = /^This account is already set up as ([a-z_]+)\.$/;

function isKindOfAccount(word: string): word is Enums["user_role"] {
  return Object.hasOwn(USER_ROLE_IN_A_SENTENCE, word);
}

function inOurWords(message: string): string {
  const kind = SET_UP_AS.exec(message)?.[1];
  return kind && isKindOfAccount(kind) ? `This account is already set up as ${USER_ROLE_IN_A_SENTENCE[kind]}.` : message;
}

export function joinRefusal(message: string): string {
  const advice = WHAT_TO_DO.find(([starts]) => message.startsWith(starts))?.[1];
  return advice ? `${inOurWords(message)} ${advice}` : message;
}
