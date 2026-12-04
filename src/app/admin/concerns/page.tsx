import type { Metadata } from "next";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { Pager } from "@/components/trust/pager";
import { Details, EmptyState, PageHeader, StatusBadge, TextLink } from "@/components/ui/display";
import type { Concern, ConcernEmployer } from "@/lib/admin/concerns";
import { concernsHref, employerHref } from "@/lib/admin/links";
import { pageNumber } from "@/lib/admin/paging";
import { CONCERNS_PER_PAGE, listConcerns } from "@/lib/admin/queries";
import { requireAdmin } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/format";
import { REPORT_CATEGORIES, REPORT_STATUS, USER_ROLES } from "@/lib/labels";

export const metadata: Metadata = { title: "Concerns" };

const unknown = <span className="text-muted">Not known</span>;

function Employer({ employer }: { employer: ConcernEmployer | null }) {
  if (!employer) return unknown;
  // An employer the student found for themselves is not an organisation here: no page to link to.
  return employer.id ? <TextLink href={employerHref(employer.id)}>{employer.name}</TextLink> : <>{employer.name} (not on T-Placement)</>;
}

// What the concern is about, as rows of label and value. Only what is needed to act on it:
// names, never contact details.
function aboutRows(concern: Concern) {
  const rows: [string, ReactNode][] = [];
  if (concern.placement === "missing") rows.push(["Placement", "A placement that is no longer on T-Placement"]);
  else if (concern.placement) {
    rows.push(["Placement", concern.placement.roleTitle]);
    rows.push(["Student", concern.placement.studentName ?? unknown]);
    rows.push(["Employer", <Employer key="employer" employer={concern.placement.employer} />]);
  }
  if (concern.listing === "missing") rows.push(["Listing", "A listing that is no longer on T-Placement"]);
  else if (concern.listing) {
    rows.push(["Listing", concern.listing.title]);
    if (!concern.placement || concern.placement === "missing") {
      rows.push(["Employer", <Employer key="employer" employer={concern.listing.employer} />]);
    }
  }
  if (concern.aboutPerson) rows.push(["Person named", concern.aboutPerson.name ?? unknown]);
  if (rows.length === 0) rows.push(["About", "Not linked to a placement or a listing"]);
  return rows;
}

// Every concern raised through the site, newest first, so that someone at T-Placement can
// read each one. Reading only: nothing here changes a concern.
export default async function AdminConcernsPage({ searchParams }: PageProps<"/admin/concerns">) {
  const [, query] = await Promise.all([requireAdmin(), searchParams]);
  const page = pageNumber(query.page);
  const { concerns, total } = await listConcerns(page);
  // A page number past the end of the list.
  if (concerns.length === 0 && page > 1) redirect(concernsHref());

  return (
    <>
      <PageHeader
        title="Concerns"
        lead="What students, employers and colleges have reported through T-Placement, newest first. You can read concerns here. They cannot be changed from this page yet."
      />
      {concerns.length === 0 ? (
        <EmptyState title="No concerns have been raised" />
      ) : (
        <>
          <ol className="space-y-4">
            {concerns.map((concern) => (
              <li key={concern.id} className="rounded-lg border border-line bg-white p-6">
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                  <h2 className="text-lg font-semibold">{REPORT_CATEGORIES[concern.category]}</h2>
                  <StatusBadge status={concern.status} labels={REPORT_STATUS} />
                </div>
                <p className="mt-1 text-sm text-muted">
                  Raised on {formatDateTime(concern.created_at)} by{" "}
                  {concern.raisedBy
                    ? `${concern.raisedBy.name ?? "someone with no name given"}${concern.raisedBy.role ? ` (${USER_ROLES[concern.raisedBy.role]})` : ""}`
                    : "someone whose account can no longer be read"}
                </p>
                <p className="mt-4 whitespace-pre-wrap break-words text-base">{concern.body}</p>
                <div className="mt-4">
                  <Details rows={aboutRows(concern)} />
                </div>
              </li>
            ))}
          </ol>
          <Pager page={page} perPage={CONCERNS_PER_PAGE} total={total} one="concern" many="concerns" hrefFor={concernsHref} />
        </>
      )}
    </>
  );
}
