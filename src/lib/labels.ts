import type { BadgeTone } from "@/components/ui/display";
import type { Database } from "@/lib/supabase/database.types";

// The words (and badge colours) the site uses for each status and category in the database.
// One place, so a status is called the same thing on every page.

type Enums = Database["public"]["Enums"];
type Labels<Key extends string> = Record<Key, { label: string; tone: BadgeTone }>;

// A listing is an employer's advert for a placement.
export const LISTING_STATUS: Labels<Enums["listing_status"]> = {
  draft: { label: "Draft", tone: "neutral" },
  live: { label: "Live", tone: "success" },
  paused: { label: "Paused", tone: "warning" },
  closed: { label: "Closed", tone: "neutral" },
};

// The same, for a listing T-Placement has paused: only T-Placement can make it live again.
export const LISTING_STATUS_PAUSED_BY_TPLACEMENT: Labels<Enums["listing_status"]> = {
  ...LISTING_STATUS,
  paused: { label: "Paused by T-Placement", tone: "warning" },
};

// The tabs on the list of listings: the same words, with "Drafts" for more than one.
export const LISTING_TABS: Record<Enums["listing_status"], string> = {
  draft: "Drafts",
  live: LISTING_STATUS.live.label,
  paused: LISTING_STATUS.paused.label,
  closed: LISTING_STATUS.closed.label,
};

export const APPLICATION_STATUS: Labels<Enums["application_status"]> = {
  applied: { label: "New", tone: "info" },
  shortlisted: { label: "Shortlisted", tone: "info" },
  offered: { label: "Offer made", tone: "warning" },
  accepted: { label: "Offer accepted", tone: "success" },
  rejected: { label: "Not successful", tone: "neutral" },
  withdrawn: { label: "Withdrawn", tone: "neutral" },
};

// A placement is one student's agreed time with an employer.
export const PLACEMENT_STATUS: Labels<Enums["placement_status"]> = {
  awaiting_approval: { label: "Waiting for the college", tone: "warning" },
  approved: { label: "Approved, not started", tone: "info" },
  rejected: { label: "Not approved by the college", tone: "error" },
  cancelled: { label: "Cancelled", tone: "neutral" },
  in_progress: { label: "In progress", tone: "success" },
  paused: { label: "Paused", tone: "warning" },
  complete: { label: "Complete", tone: "success" },
  ended_early: { label: "Ended early", tone: "neutral" },
};

// The tabs on the list of placements. Each of the first four gathers the statuses an
// employer thinks of together (src/lib/placements/filters.ts). The last two pick out the
// placements that are waiting for the employer.
export const PLACEMENT_TABS = {
  current: "Current",
  waiting: PLACEMENT_STATUS.awaiting_approval.label,
  finished: "Finished",
  "not-going-ahead": "Not going ahead",
  "ready-to-start": PLACEMENT_STATUS.approved.label,
  "hours-to-confirm": "Hours to confirm",
} as const;

// How a placement came about.
export const PLACEMENT_SOURCES: Record<Enums["placement_source"], string> = {
  platform: "Through one of your listings",
  self_found: "Arranged by the student, not through a listing",
};

export const HOURS_STATUS: Labels<Enums["hours_status"]> = {
  submitted: { label: "To confirm", tone: "warning" },
  confirmed: { label: "Confirmed", tone: "success" },
  queried: { label: "Queried", tone: "info" },
};

export const VERIFICATION_STATUS_BADGE: Labels<Enums["verification_status"]> = {
  pending: { label: "Waiting to be verified", tone: "warning" },
  verified: { label: "Verified", tone: "success" },
  rejected: { label: "Not verified", tone: "error" },
  suspended: { label: "Suspended", tone: "error" },
};

// The same statuses as short names, for the tabs on T-Placement's queue of employers.
export const VERIFICATION_QUEUE_TABS: Record<Enums["verification_status"], string> = {
  pending: "Waiting",
  verified: "Verified",
  rejected: "Not verified",
  suspended: "Suspended",
};

// The steps an employer goes through before we verify it (src/lib/documents/checklist.ts),
// in the words the employer sees.
export const CHECK_STEP_STATUS: Labels<"done" | "waiting" | "todo" | "recommended"> = {
  done: { label: "Done", tone: "success" },
  waiting: { label: "Waiting for us to check", tone: "info" },
  todo: { label: "To do", tone: "warning" },
  recommended: { label: "Recommended", tone: "neutral" },
};

// What an employer has given us so far, in the words T-Placement's own staff see
// (src/lib/admin/provided.ts).
export const PROVIDED_STATUS: Labels<"given" | "checked" | "to_check" | "expired" | "missing"> = {
  given: { label: "Given", tone: "success" },
  checked: { label: "Checked", tone: "success" },
  to_check: { label: "To check", tone: "warning" },
  expired: { label: "Expired", tone: "error" },
  missing: { label: "Not given", tone: "neutral" },
};

// One uploaded document. Pages add the date: "Checked on 3 December 2026".
export const DOCUMENT_STATUS: Labels<"waiting" | "checked" | "expired"> = {
  waiting: { label: "Waiting to be checked", tone: "warning" },
  checked: { label: "Checked", tone: "success" },
  expired: { label: "Expired", tone: "error" },
};

export const REPORT_STATUS: Labels<Enums["report_status"]> = {
  open: { label: "Open", tone: "warning" },
  investigating: { label: "Being looked into", tone: "info" },
  closed: { label: "Closed", tone: "neutral" },
};

// The kinds of account, for saying who someone is on T-Placement's own pages.
export const USER_ROLES: Record<Enums["user_role"], string> = {
  student: "Student",
  employer: "Employer",
  college: "College staff",
  dfe: "Department for Education",
  admin: "T-Placement",
};

// The same kinds of account inside a sentence: "This account is already set up as a student".
export const USER_ROLE_IN_A_SENTENCE: Record<Enums["user_role"], string> = {
  student: "a student",
  employer: "an employer",
  college: "college staff",
  dfe: "Department for Education staff",
  admin: "T-Placement staff",
};

export const MEMBERSHIP_ROLES: Record<Enums["membership_role"], string> = {
  admin: "Admin",
  member: "Member",
};

// The same roles inside a sentence: "You will join as a member".
export const MEMBERSHIP_ROLE_IN_A_SENTENCE: Record<Enums["membership_role"], string> = {
  admin: "an admin",
  member: "a member",
};

// The categories of a concern inside a sentence: "a concern about health and safety".
// (REPORT_CATEGORIES, further down, has them as the choices on a form.)
export const REPORT_CATEGORIES_IN_A_SENTENCE: Record<Enums["report_category"], string> = {
  safeguarding: "safeguarding",
  conduct: "behaviour or conduct",
  health_and_safety: "health and safety",
  listing: "a listing",
  other: "something else",
};

export const DOCUMENT_KINDS: Record<Enums["document_kind"], string> = {
  insurance: "Employer's liability insurance",
  risk_assessment: "Risk assessment",
  agreement: "Agreement",
  other: "Other document",
};

export const REPORT_CATEGORIES: Record<Enums["report_category"], string> = {
  safeguarding: "Safeguarding: someone may be at risk of harm",
  conduct: "Behaviour or conduct",
  health_and_safety: "Health and safety",
  listing: "A problem with a listing",
  other: "Something else",
};

// Who wrote a message, shown after their name when they are not from the employer reading
// it: "Chris College, college staff". The keys are the sides thread_participants() returns.
export const THREAD_SIDES: Record<"student" | "college" | "tplacement", string> = {
  student: "student",
  college: "college staff",
  tplacement: "T-Placement",
};

export const REMOTE_MODES: Record<Enums["remote_mode"], string> = {
  on_site: "On site",
  hybrid: "Partly on site, partly remote",
  remote: "Remote",
};

export const PLACEMENT_PATTERNS: Record<Enums["placement_pattern"], string> = {
  block: "Block: full weeks in a row",
  day_release: "Day release: set days each week",
  mixed: "A mix of both",
};

// For dropdowns: [value, label] pairs in the order written above.
export function choices<Key extends string>(labels: Record<Key, string | { label: string }>): [Key, string][] {
  return (Object.entries(labels) as [Key, string | { label: string }][]).map(([value, entry]) => [
    value,
    typeof entry === "string" ? entry : entry.label,
  ]);
}
