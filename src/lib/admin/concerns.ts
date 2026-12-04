import type { Database } from "@/lib/supabase/database.types";

// Putting a page of concerns together from the rows they point to. A concern is a row in
// the reports table: what someone wrote, who they are, and the placement or listing it is
// about. The names live in other tables, so they are read in a few batches (one query per
// table, not one per concern) and joined here.

type Enums = Database["public"]["Enums"];

export type ReportRow = {
  id: string;
  category: Enums["report_category"];
  body: string;
  status: Enums["report_status"];
  created_at: string;
  raised_by: string | null;
  about_user_id: string | null;
  placement_id: string | null;
  listing_id: string | null;
  // The admin who last picked the concern up or closed it, and when. Both null while it is open.
  handled_by: string | null;
  handled_at: string | null;
};

export type PlacementRow = {
  id: string;
  role_title: string;
  student_id: string;
  employer_id: string | null;
  // A placement the student found for themselves, with an employer that is not on T-Placement.
  invited_employer_name: string | null;
};

export type ListingRow = { id: string; title: string; employer_id: string };
export type OrganisationRow = { id: string; name: string };
export type ProfileRow = { id: string; full_name: string | null; role: Enums["user_role"] | null };

export type ConcernEmployer = {
  // Null when the employer is not an organisation on T-Placement, so there is no page to link to.
  id: string | null;
  name: string;
};

export type Concern = {
  id: string;
  category: Enums["report_category"];
  body: string;
  status: Enums["report_status"];
  created_at: string;
  // Null when the person's record can no longer be read.
  raisedBy: { name: string | null; role: Enums["user_role"] | null } | null;
  // The person the concern names, when the reporter named one.
  aboutPerson: { name: string | null } | null;
  // Who is looking into it, or closed it, and when. Null while it is open.
  handled: { by: string | null; at: string } | null;
  // What it is about. "missing": it pointed at a placement or listing that can no longer be read.
  placement: { roleTitle: string; studentName: string | null; employer: ConcernEmployer | null } | "missing" | null;
  listing: { title: string; employer: ConcernEmployer | null } | "missing" | null;
};

// Every id in a list, once each, without the empty ones.
export function distinct(ids: (string | null | undefined)[]): string[] {
  return [...new Set(ids.filter((id): id is string => typeof id === "string" && id.length > 0))];
}

const byId = <Row extends { id: string }>(rows: Row[]) => new Map(rows.map((row) => [row.id, row]));

export function assembleConcerns(
  reports: ReportRow[],
  related: { placements: PlacementRow[]; listings: ListingRow[]; organisations: OrganisationRow[]; profiles: ProfileRow[] },
): Concern[] {
  const placements = byId(related.placements);
  const listings = byId(related.listings);
  const organisations = byId(related.organisations);
  const profiles = byId(related.profiles);

  const employerOf = (employerId: string | null, otherName: string | null = null): ConcernEmployer | null => {
    const organisation = employerId ? organisations.get(employerId) : undefined;
    if (organisation) return { id: organisation.id, name: organisation.name };
    return otherName ? { id: null, name: otherName } : null;
  };

  return reports.map((report) => {
    const raisedBy = report.raised_by ? profiles.get(report.raised_by) : undefined;
    const about = report.about_user_id ? profiles.get(report.about_user_id) : undefined;
    const placement = report.placement_id ? placements.get(report.placement_id) : undefined;
    const listing = report.listing_id ? listings.get(report.listing_id) : undefined;
    return {
      id: report.id,
      category: report.category,
      body: report.body,
      status: report.status,
      created_at: report.created_at,
      raisedBy: raisedBy ? { name: raisedBy.full_name, role: raisedBy.role } : null,
      aboutPerson: report.about_user_id ? { name: about?.full_name ?? null } : null,
      handled:
        report.status !== "open" && report.handled_at
          ? { by: (report.handled_by && profiles.get(report.handled_by)?.full_name) || null, at: report.handled_at }
          : null,
      placement: placement
        ? {
            roleTitle: placement.role_title,
            studentName: profiles.get(placement.student_id)?.full_name ?? null,
            employer: employerOf(placement.employer_id, placement.invited_employer_name),
          }
        : report.placement_id
          ? "missing"
          : null,
      listing: listing
        ? { title: listing.title, employer: employerOf(listing.employer_id) }
        : report.listing_id
          ? "missing"
          : null,
    };
  });
}

type ReportStatus = Enums["report_status"];

// What an admin can do with a concern next, as buttons, the usual next step first. Picking
// a concern up says that someone is dealing with it; "Stop looking into it" is for a
// concern picked up by mistake. A closed concern can be opened again.
export const CONCERN_MOVES: Record<ReportStatus, readonly { to: ReportStatus; label: string }[]> = {
  open: [
    { to: "investigating", label: "Start looking into it" },
    { to: "closed", label: "Close" },
  ],
  investigating: [
    { to: "closed", label: "Close" },
    { to: "open", label: "Stop looking into it" },
  ],
  closed: [{ to: "open", label: "Reopen" }],
};

export function isReportStatus(value: unknown): value is ReportStatus {
  return typeof value === "string" && Object.hasOwn(CONCERN_MOVES, value);
}

// Who has the concern, in a sentence. Null while nobody has picked it up. An admin's
// account can be deleted; the concern then keeps when it was handled, and no name.
export function handledLine(concern: Pick<Concern, "status" | "handled">, when: (at: string) => string): string | null {
  if (!concern.handled) return null;
  const { by, at } = concern.handled;
  const [what, since] = concern.status === "closed" ? ["Closed", "on"] : ["Being looked into", "since"];
  return by
    ? `${what} by ${by} ${since} ${when(at)}.`
    : `${what} ${since} ${when(at)}, by an admin whose account has since been deleted.`;
}
