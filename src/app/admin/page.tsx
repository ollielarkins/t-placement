import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Pager } from "@/components/trust/pager";
import { EmptyState, FilterTabs, PageHeader, StatusBadge, Table, Td, TextLink } from "@/components/ui/display";
import { statusFrom, type VerificationStatus } from "@/lib/admin/decisions";
import { employerHref, queueHref } from "@/lib/admin/links";
import { pageNumber } from "@/lib/admin/paging";
import { whatIsProvided } from "@/lib/admin/provided";
import { countEmployers, EMPLOYERS_PER_PAGE, listEmployers } from "@/lib/admin/queries";
import { requireAdmin } from "@/lib/auth/session";
import { londonDate } from "@/lib/documents/checklist";
import { formatDate, todayInLondon } from "@/lib/format";
import { PROVIDED_STATUS, VERIFICATION_QUEUE_TABS } from "@/lib/labels";

export const metadata: Metadata = { title: "Employer checks" };

const TABS: VerificationStatus[] = ["pending", "verified", "rejected", "suspended"];

const CAPTIONS: Record<VerificationStatus, string> = {
  pending: "Employers waiting to be checked, the one that has waited longest first",
  verified: "Verified employers, the most recently verified first",
  rejected: "Employers we could not verify, the most recently changed first",
  suspended: "Suspended employers, the most recently changed first",
};

const NOTHING_HERE: Record<VerificationStatus, string> = {
  pending: "No employers are waiting to be checked",
  verified: "No employers have been verified yet",
  rejected: "No employers are marked as not verified",
  suspended: "No employers are suspended",
};

// The queue of employers. Nothing an employer lists can be seen by students until one of
// T-Placement's admins has verified it, so the employers still waiting come first.
export default async function AdminHome({ searchParams }: PageProps<"/admin">) {
  const [, query] = await Promise.all([requireAdmin(), searchParams]);
  const status = statusFrom(query.status) ?? "pending";
  const page = pageNumber(query.page);

  const [counts, { employers, total }] = await Promise.all([countEmployers(), listEmployers(status, page)]);
  // A page number past the end of the list (an old link, or the list got shorter).
  if (employers.length === 0 && page > 1) redirect(queueHref(status));

  const today = todayInLondon();

  return (
    <>
      <PageHeader title="Employer checks" lead="Every employer is checked before students can see its listings." />
      <FilterTabs
        label="Employers by status"
        tabs={TABS.map((tab) => ({
          href: queueHref(tab),
          label: VERIFICATION_QUEUE_TABS[tab],
          current: tab === status,
          count: counts[tab],
        }))}
      />
      {employers.length === 0 ? (
        <EmptyState title={NOTHING_HERE[status]} />
      ) : (
        <>
          <Table caption={CAPTIONS[status]} head={["Employer", "Signed up", "Safeguarding lead", "Insurance", "Risk assessment"]}>
            {employers.map((organisation) => {
              const provided = whatIsProvided(organisation.employer, organisation.documents, today);
              return (
                <tr key={organisation.id}>
                  <Td>
                    <TextLink href={employerHref(organisation.id)}>{organisation.name}</TextLink>
                    {organisation.town ? <span className="block text-muted">{organisation.town}</span> : null}
                  </Td>
                  <Td>{formatDate(londonDate(organisation.created_at))}</Td>
                  <Td>
                    <StatusBadge status={provided.safeguardingLead} labels={PROVIDED_STATUS} />
                  </Td>
                  <Td>
                    <StatusBadge status={provided.insurance} labels={PROVIDED_STATUS} />
                  </Td>
                  <Td>
                    <StatusBadge status={provided.riskAssessment} labels={PROVIDED_STATUS} />
                  </Td>
                </tr>
              );
            })}
          </Table>
          <Pager
            page={page}
            perPage={EMPLOYERS_PER_PAGE}
            total={total}
            one="employer"
            many="employers"
            hrefFor={(to) => queueHref(status, to)}
          />
        </>
      )}
    </>
  );
}
