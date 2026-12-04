import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FlashNotice } from "@/components/flash";
import { ActionButton } from "@/components/pipeline/action-button";
import { ConcernCard } from "@/components/pipeline/concern-card";
import { HoursCard } from "@/components/pipeline/hours-card";
import { Thread } from "@/components/pipeline/thread";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardTitle, Details, PageHeader, StatusBadge, TextLink } from "@/components/ui/display";
import { applicationLink } from "@/lib/applications/links";
import { requireEmployer } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/format";
import { PLACEMENT_SOURCES, PLACEMENT_STATUS } from "@/lib/labels";
import { listingLink } from "@/lib/listings/links";
import { dateRange } from "@/lib/listings/words";
import { getThread } from "@/lib/messages/thread";
import { cannotWrite } from "@/lib/messages/words";
import { neverStarted, placementMoves } from "@/lib/placements/filters";
import { getHoursLog, getHoursOutcome } from "@/lib/placements/hours";
import {
  completePlacementLink,
  endPlacementLink,
  pausePlacementLink,
  placementLink,
  placementsLink,
  reportConcernLink,
} from "@/lib/placements/links";
import { PLACEMENT_NOTICES } from "@/lib/placements/notices";
import { getPlacement } from "@/lib/placements/queries";
import { completeBlocker, hoursCount, reasonHeading, statusMeaning } from "@/lib/placements/words";
import { resumePlacement, startPlacement } from "../actions";

// The student's name is not put in the page title: titles end up in browser history and
// on shared screens.
export const metadata: Metadata = { title: "Placement" };

export default async function PlacementPage({ params, searchParams }: PageProps<"/employer/placements/[id]">) {
  const [{ user, organisation }, { id }, query] = await Promise.all([requireEmployer(), params, searchParams]);
  const placement = await getPlacement(organisation.id, id);
  if (!placement) notFound();

  const allMessages = query.messages === "all";
  const allHours = query.hours === "all";
  // A placement the college turned down, or the student cancelled, never had hours.
  const hasHours = !neverStarted(placement.status);
  const [thread, log, outcome] = await Promise.all([
    placement.threadId ? getThread(placement.threadId, user.id, { all: allMessages }) : null,
    hasHours ? getHoursLog(placement.id, { all: allHours }) : null,
    hasHours ? getHoursOutcome(placement.id, user.id, query) : null,
  ]);

  const { student } = placement;
  const moves = placementMoves(placement.status, placement.paused_by_side);
  const fields = { placement_id: placement.id };
  const reason = reasonHeading(placement.status);
  // Why "Mark as complete" is not offered yet, when it is not.
  const blocker = moves.complete && log ? completeBlocker(placement.hours_target, log.totals.confirmed) : null;
  // Each of these two links keeps what the other has opened up.
  const showing = { messages: allMessages ? ("all" as const) : undefined, hours: allHours ? ("all" as const) : undefined };

  return (
    <>
      <FlashNotice notice={query.notice} messages={PLACEMENT_NOTICES} />
      <PageHeader
        title={student.name}
        lead={`Placement: ${placement.role_title}`}
        back={{ href: placementsLink(), label: "placements" }}
        actions={
          <ButtonLink href={reportConcernLink(placement.id)} variant="secondary">
            Report a concern
          </ButtonLink>
        }
      />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Card>
            <CardTitle>About the placement</CardTitle>
            <div className="mt-2">
              <Details
                rows={[
                  ["Student", student.name],
                  ["College", student.college ?? <span className="text-muted">Not confirmed by a college yet</span>],
                  ["Route", student.route],
                  ["T Level subject", student.subject],
                  ["Role", placement.role_title],
                  ["Dates", dateRange(placement.start_date, placement.end_date)],
                  ["Hours to complete", hoursCount(placement.hours_target)],
                  [
                    "How it came about",
                    <>
                      {PLACEMENT_SOURCES[placement.source]}
                      {placement.listing ? (
                        <span className="mt-1 block">
                          Listing: <TextLink href={listingLink(placement.listing.id)}>{placement.listing.title}</TextLink>
                        </span>
                      ) : null}
                      {placement.listing && placement.application_id ? (
                        <span className="mt-1 block">
                          <TextLink href={applicationLink(placement.application_id)}>See the student&apos;s application</TextLink>
                        </span>
                      ) : null}
                    </>,
                  ],
                ]}
              />
            </div>
          </Card>
        </div>

        {/* Beside everything else on a wide screen. On a narrow one it comes second: what
            the placement is, where it stands and what can be done, then hours and messages. */}
        <div className="space-y-6 lg:row-span-3">
          <Card>
            <CardTitle>Status</CardTitle>
            <p className="mt-3">
              <StatusBadge status={placement.status} labels={PLACEMENT_STATUS} />
            </p>
            <p className="mt-3 text-sm">{statusMeaning(placement.status, placement.source)}</p>
            {reason && placement.status_reason ? (
              <div className="mt-3 text-sm">
                <p className="font-semibold text-navy">{reason}</p>
                <p className="mt-1 whitespace-pre-wrap break-words">{placement.status_reason}</p>
              </div>
            ) : null}
            {placement.status === "paused" && placement.paused_by_side === "college" ? (
              <p className="mt-3 text-sm">The student&apos;s college paused this placement, so only the college can restart it.</p>
            ) : null}
            {placement.college_decided_at && !neverStarted(placement.status) ? (
              <p className="mt-3 text-sm text-muted">
                Approved by the college on {formatDateTime(placement.college_decided_at)}.
              </p>
            ) : null}

            {moves.start || moves.resume || moves.complete || moves.pause || moves.endEarly ? (
              <div className="mt-6 space-y-3">
                {moves.start ? (
                  <ActionButton action={startPlacement} fields={fields}>
                    Confirm the placement has started
                  </ActionButton>
                ) : null}
                {moves.resume ? (
                  <ActionButton action={resumePlacement} fields={fields}>
                    Resume the placement
                  </ActionButton>
                ) : null}
                {moves.complete ? (
                  blocker ? (
                    <p className="text-sm">{blocker}</p>
                  ) : (
                    <>
                      <p className="text-sm">The confirmed hours have reached the target.</p>
                      <p>
                        <ButtonLink href={completePlacementLink(placement.id)}>Mark as complete</ButtonLink>
                      </p>
                    </>
                  )
                ) : null}
                <p className="flex flex-wrap gap-3">
                  {moves.pause ? (
                    <ButtonLink href={pausePlacementLink(placement.id)} variant="secondary">
                      Pause the placement
                    </ButtonLink>
                  ) : null}
                  {moves.endEarly ? (
                    <ButtonLink href={endPlacementLink(placement.id)} variant="secondary">
                      {placement.status === "approved" ? "It will not go ahead" : "End the placement early"}
                    </ButtonLink>
                  ) : null}
                </p>
              </div>
            ) : null}
          </Card>

          <ConcernCard placementId={placement.id} />
        </div>

        {log ? (
          <div className="lg:col-span-2">
            <HoursCard
              placement={placement}
              log={log}
              outcome={outcome}
              allHref={placementLink(placement.id, { ...showing, hours: "all", fragment: "hours" })}
              showingAll={allHours}
            />
          </div>
        ) : null}

        {thread ? (
          <div className="lg:col-span-2">
            <Thread
              thread={thread}
              studentName={student.name}
              allHref={placementLink(placement.id, { ...showing, messages: "all", fragment: "messages" })}
              justSent={query.notice === "message-sent"}
              stopped={cannotWrite({
                application: null,
                placement: placement.status,
                organisation: organisation.status,
                studentConfirmed: student.college !== null,
              })}
            />
          </div>
        ) : null}
      </div>
    </>
  );
}
