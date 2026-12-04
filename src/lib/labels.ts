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

export const MEMBERSHIP_ROLES: Record<Enums["membership_role"], string> = {
  admin: "Admin",
  member: "Member",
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
