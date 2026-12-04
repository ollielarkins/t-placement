import type { Metadata } from "next";
import { Pager } from "@/components/pipeline/pager";
import { EmptyState, FilterTabs, PageHeader, StatusBadge, Table, Td, TextLink } from "@/components/ui/display";
import { requireEmployer } from "@/lib/auth/session";
import { PLACEMENT_STATUS, PLACEMENT_TABS } from "@/lib/labels";
import { pageOf } from "@/lib/listings/paging";
import { dateRange } from "@/lib/listings/words";
import { PLACEMENT_FILTERS, PLACEMENT_GROUP_KEYS, placementFilter, type PlacementFilter } from "@/lib/placements/filters";
import { placementLink, placementsLink } from "@/lib/placements/links";
import { countPlacements, listPlacements } from "@/lib/placements/queries";
import { daysCount, formatHours, hoursCount } from "@/lib/placements/words";

export const metadata: Metadata = { title: "Placements" };

// What to say when the tab being looked at has nothing under it.
const NOTHING_HERE: Record<PlacementFilter, string> = {
  current: "No placement is approved, in progress or paused at the moment.",
  waiting: "No placement is waiting for a college to approve it.",
  finished: "No placement has finished yet.",
  "not-going-ahead": "No placement has been turned down by a college or cancelled.",
  "ready-to-start": "No placement is approved and waiting for you to confirm it has started.",
  "hours-to-confirm": "There are no hours waiting for you to confirm.",
};

export default async function PlacementsPage({ searchParams }: PageProps<"/employer/placements">) {
  const [{ organisation }, query] = await Promise.all([requireEmployer(), searchParams]);
  const filter = placementFilter(query.status);

  const counts = await countPlacements(organisation.id);
  const all = PLACEMENT_GROUP_KEYS.reduce((sum, group) => sum + counts[group], 0);
  const paging = pageOf(query.page, counts[filter]);
  const placements =
    paging.total > 0 ? await listPlacements(organisation.id, { filter, from: paging.from, to: paging.to }) : [];

  return (
    <>
      <PageHeader
        title="Placements"
        lead="A placement is a student's agreed time with you. Confirm the hours they log as they go."
      />
      {all === 0 ? (
        <EmptyState title="No placements yet">
          <p>
            A placement is created when a student accepts your offer. It can start once the student&apos;s college has
            approved it.
          </p>
          <p className="mt-4">
            <TextLink href="/employer/applications">See your applications</TextLink>
          </p>
        </EmptyState>
      ) : (
        <>
          <FilterTabs
            label="Placements by status"
            tabs={PLACEMENT_FILTERS.map((tab) => ({
              href: placementsLink({ status: tab }),
              label: PLACEMENT_TABS[tab],
              current: filter === tab,
              count: counts[tab],
            }))}
          />
          {placements.length === 0 ? (
            <EmptyState title="No placements here">
              <p>{NOTHING_HERE[filter]}</p>
            </EmptyState>
          ) : (
            <Table caption="Placements" head={["Student", "Role", "Dates", "Status", "Hours confirmed", "Hours to confirm"]}>
              {placements.map((placement) => (
                <tr key={placement.id}>
                  <Td>
                    <TextLink href={placementLink(placement.id)}>{placement.student.name}</TextLink>
                  </Td>
                  <Td className="break-words">{placement.role_title}</Td>
                  <Td>
                    {dateRange(placement.start_date, placement.end_date) || <span className="text-muted">Not set</span>}
                  </Td>
                  <Td className="whitespace-nowrap">
                    <StatusBadge status={placement.status} labels={PLACEMENT_STATUS} />
                  </Td>
                  <Td>
                    {formatHours(placement.hours.confirmed)} of {formatHours(placement.hours_target)}
                  </Td>
                  <Td>
                    {placement.hours.waitingDays > 0 ? (
                      <>
                        {hoursCount(placement.hours.waiting)}
                        <span className="block text-muted">{daysCount(placement.hours.waitingDays)}</span>
                      </>
                    ) : (
                      <span className="text-muted">None</span>
                    )}
                  </Td>
                </tr>
              ))}
            </Table>
          )}
          <Pager paging={paging} label="Pages of placements" hrefFor={(page) => placementsLink({ status: filter, page })} />
        </>
      )}
    </>
  );
}
