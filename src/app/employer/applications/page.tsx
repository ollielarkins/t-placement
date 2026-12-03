import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Pager } from "@/components/pipeline/pager";
import { EmptyState, FilterTabs, PageHeader, StatusBadge, Table, Td, TextLink } from "@/components/ui/display";
import { APPLICATION_STATUSES, applicationFilter } from "@/lib/applications/filters";
import { applicationLink, applicationsLink } from "@/lib/applications/links";
import { countApplicationsByStatus, listApplications } from "@/lib/applications/queries";
import { dayOf } from "@/lib/applications/words";
import { requireEmployer } from "@/lib/auth/session";
import { APPLICATION_STATUS } from "@/lib/labels";
import { listingLink } from "@/lib/listings/links";
import { pageOf } from "@/lib/listings/paging";
import { getListing } from "@/lib/listings/queries";

export const metadata: Metadata = { title: "Applications" };

export default async function ApplicationsPage({ searchParams }: PageProps<"/employer/applications">) {
  const [{ organisation }, query] = await Promise.all([requireEmployer(), searchParams]);
  const filter = applicationFilter(query.status);

  // ?listing=<id> narrows the list to one listing, which has to be one of ours.
  const listing = typeof query.listing === "string" ? await getListing(organisation.id, query.listing) : null;
  if (query.listing !== undefined && !listing) notFound();

  const scope = { organisationId: organisation.id, listingId: listing?.id };
  const counts = await countApplicationsByStatus(scope);
  const all = APPLICATION_STATUSES.reduce((sum, status) => sum + counts[status], 0);
  const paging = pageOf(query.page, filter === "all" ? all : counts[filter]);
  const applications =
    paging.total > 0 ? await listApplications(scope, { status: filter, from: paging.from, to: paging.to }) : [];

  return (
    <>
      <PageHeader title="Applications" lead="Students who have applied to your listings. The newest are first." />
      {listing ? (
        <p className="mb-6 text-sm">
          Showing applications for <TextLink href={listingLink(listing.id)}>{listing.title}</TextLink> only.{" "}
          <TextLink href={applicationsLink({ status: filter })}>See applications for all listings</TextLink>
        </p>
      ) : null}
      {all === 0 ? (
        <EmptyState title={listing ? "Nobody has applied to this listing yet" : "No applications yet"}>
          <p>Students apply to your live listings. When someone applies, their application appears here.</p>
          {listing ? null : (
            <p className="mt-4">
              <TextLink href="/employer/listings">See your listings</TextLink>
            </p>
          )}
        </EmptyState>
      ) : (
        <>
          <FilterTabs
            label="Applications by status"
            tabs={[
              ...APPLICATION_STATUSES.map((status) => ({
                href: applicationsLink({ status, listing: listing?.id }),
                label: APPLICATION_STATUS[status].label,
                current: filter === status,
                count: counts[status],
              })),
              { href: applicationsLink({ status: "all", listing: listing?.id }), label: "All", current: filter === "all", count: all },
            ]}
          />
          {applications.length === 0 ? (
            <EmptyState title="No applications here">
              <p>
                No application has this status at the moment.{" "}
                <TextLink href={applicationsLink({ status: "all", listing: listing?.id })}>See all applications</TextLink>
              </p>
            </EmptyState>
          ) : (
            <Table caption="Applications" head={["Student", "Listing", "College and route", "Applied", "Status"]}>
              {applications.map((application) => (
                <tr key={application.id}>
                  <Td>
                    <TextLink href={applicationLink(application.id)}>{application.student.name}</TextLink>
                  </Td>
                  <Td>{application.listing.title}</Td>
                  <Td>
                    {application.student.college ?? <span className="text-muted">College not confirmed yet</span>}
                    <span className="block text-muted">{application.student.route ?? "Route not given"}</span>
                  </Td>
                  <Td>{dayOf(application.created_at)}</Td>
                  <Td>
                    <StatusBadge status={application.status} labels={APPLICATION_STATUS} />
                  </Td>
                </tr>
              ))}
            </Table>
          )}
          <Pager
            paging={paging}
            label="Pages of applications"
            hrefFor={(page) => applicationsLink({ status: filter, listing: listing?.id, page })}
          />
        </>
      )}
    </>
  );
}
