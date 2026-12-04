import type { Metadata } from "next";
import { FlashNotice } from "@/components/flash";
import { Pager } from "@/components/pipeline/pager";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState, FilterTabs, PageHeader, StatusBadge, Table, Td, TextLink } from "@/components/ui/display";
import { applicationsLink } from "@/lib/applications/links";
import { requireEmployer } from "@/lib/auth/session";
import { formatDate } from "@/lib/format";
import { LISTING_STATUS, LISTING_STATUS_PAUSED_BY_TPLACEMENT, LISTING_TABS } from "@/lib/labels";
import { LISTING_STATUSES, listingStatusFilter } from "@/lib/listings/filters";
import { listingLink, listingsLink } from "@/lib/listings/links";
import { LISTING_NOTICES } from "@/lib/listings/notices";
import { pageOf } from "@/lib/listings/paging";
import { countListingsByStatus, listListings } from "@/lib/listings/queries";
import { applicationsCount, dateRange } from "@/lib/listings/words";

export const metadata: Metadata = { title: "Listings" };

export default async function ListingsPage({ searchParams }: PageProps<"/employer/listings">) {
  const [{ organisation }, query] = await Promise.all([requireEmployer(), searchParams]);
  const status = listingStatusFilter(query.status);

  const counts = await countListingsByStatus(organisation.id);
  const all = LISTING_STATUSES.reduce((sum, each) => sum + counts[each], 0);
  const paging = pageOf(query.page, status ? counts[status] : all);
  const listings = paging.total > 0 ? await listListings(organisation.id, { status, from: paging.from, to: paging.to }) : [];

  return (
    <>
      <FlashNotice notice={query.notice} messages={LISTING_NOTICES} />
      <PageHeader
        title="Listings"
        lead="A listing is your advert for a placement. Students apply to it."
        actions={<ButtonLink href="/employer/listings/new">Create a listing</ButtonLink>}
      />
      {all === 0 ? (
        <EmptyState title="You have not created a listing yet">
          <p>
            A listing tells students what they would do on a placement with you, where and when. You can save it as a
            draft and come back to it.
          </p>
          <p className="mt-4">
            <ButtonLink href="/employer/listings/new">Create your first listing</ButtonLink>
          </p>
        </EmptyState>
      ) : (
        <>
          <FilterTabs
            label="Listings by status"
            tabs={[
              { href: listingsLink(), label: "All", current: !status, count: all },
              ...LISTING_STATUSES.map((each) => ({
                href: listingsLink({ status: each }),
                label: LISTING_TABS[each],
                current: status === each,
                count: counts[each],
              })),
            ]}
          />
          {listings.length === 0 ? (
            <EmptyState title="No listings here">
              <p>
                None of your listings has this status at the moment. <TextLink href="/employer/listings">See all listings</TextLink>
              </p>
            </EmptyState>
          ) : (
            <Table caption="Your listings" head={["Listing", "Status", "Places", "Dates", "Closing date", "Applications"]}>
              {listings.map((listing) => (
                <tr key={listing.id}>
                  <Td>
                    <TextLink href={listingLink(listing.id)}>{listing.title}</TextLink>
                  </Td>
                  <Td>
                    <StatusBadge
                      status={listing.status}
                      labels={listing.pausedByTplacement ? LISTING_STATUS_PAUSED_BY_TPLACEMENT : LISTING_STATUS}
                    />
                  </Td>
                  <Td>{listing.places}</Td>
                  <Td>{dateRange(listing.start_date, listing.end_date) || <span className="text-muted">Not set</span>}</Td>
                  <Td>
                    {listing.closing_date ? formatDate(listing.closing_date) : <span className="text-muted">None</span>}
                  </Td>
                  <Td>
                    {listing.applications.total > 0 ? (
                      <TextLink href={applicationsLink({ listing: listing.id, status: "all" })}>
                        {applicationsCount(listing.applications.total, listing.applications.fresh)}
                      </TextLink>
                    ) : (
                      <span className="text-muted">None yet</span>
                    )}
                  </Td>
                </tr>
              ))}
            </Table>
          )}
          <Pager paging={paging} label="Pages of listings" hrefFor={(page) => listingsLink({ status, page })} />
        </>
      )}
    </>
  );
}
