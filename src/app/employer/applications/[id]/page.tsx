import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FlashNotice } from "@/components/flash";
import { ActionButton } from "@/components/pipeline/action-button";
import { Thread } from "@/components/pipeline/thread";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardTitle, Details, PageHeader, StatusBadge, TextLink } from "@/components/ui/display";
import { applicationLink, applicationsLink, notSuccessfulLink, offerLink } from "@/lib/applications/links";
import { APPLICATION_NOTICES } from "@/lib/applications/notices";
import { getApplication } from "@/lib/applications/queries";
import { statusMeaning } from "@/lib/applications/words";
import { requireEmployer } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/format";
import { APPLICATION_STATUS, LISTING_STATUS } from "@/lib/labels";
import { listingLink } from "@/lib/listings/links";
import { placesFilled, placesSummary } from "@/lib/listings/words";
import { getThread } from "@/lib/messages/thread";
import { cannotWrite } from "@/lib/messages/words";
import { placementLink } from "@/lib/placements/links";
import { shortlistApplication } from "../actions";

// The student's name is not put in the page title: titles end up in browser history and
// on shared screens.
export const metadata: Metadata = { title: "Application" };

export default async function ApplicationPage({ params, searchParams }: PageProps<"/employer/applications/[id]">) {
  const [{ user, organisation }, { id }, query] = await Promise.all([requireEmployer(), params, searchParams]);
  const application = await getApplication(organisation.id, id);
  if (!application) notFound();
  const thread = application.threadId
    ? await getThread(application.threadId, user.id, { all: query.messages === "all" })
    : null;

  const { student, listing, places, placement } = application;
  const undecided = application.status === "applied" || application.status === "shortlisted";
  const filled = placesFilled(places.total, places.accepted);
  const fields = { application_id: application.id };

  return (
    <>
      <FlashNotice notice={query.notice} messages={APPLICATION_NOTICES} />
      <PageHeader
        title={student.name}
        lead={`Application for ${listing.title}`}
        back={{ href: applicationsLink(), label: "applications" }}
      />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardTitle>About the student</CardTitle>
            <div className="mt-2">
              <Details
                rows={[
                  ["Name", student.name],
                  ["College", student.college ?? <span className="text-muted">Not confirmed by a college yet</span>],
                  ["Route", student.route],
                  ["T Level subject", student.subject],
                ]}
              />
            </div>
          </Card>
          <Card>
            <CardTitle>Cover note</CardTitle>
            {application.cover_note ? (
              <p className="mt-3 whitespace-pre-wrap break-words text-base">{application.cover_note}</p>
            ) : (
              <p className="mt-3 text-sm text-muted">The student did not write a cover note.</p>
            )}
          </Card>
        </div>

        {/* Beside both rows on a wide screen, so the messages sit straight under the cover
            note. On a narrow one it comes between them: who, what they wrote, the decision,
            then the conversation. */}
        <div className="space-y-6 lg:row-span-2">
          <Card>
            <CardTitle>Status</CardTitle>
            <p className="mt-3">
              <StatusBadge status={application.status} labels={APPLICATION_STATUS} />
            </p>
            <p className="mt-3 text-sm">{statusMeaning(application.status, placement?.status ?? null)}</p>
            {application.status === "rejected" && application.status_reason ? (
              <div className="mt-3 text-sm">
                <p className="font-semibold text-navy">The reason you gave the student</p>
                <p className="mt-1 whitespace-pre-wrap break-words">{application.status_reason}</p>
              </div>
            ) : null}
            {placement ? (
              <p className="mt-3 text-sm">
                <TextLink href={placementLink(placement.id)}>See the placement</TextLink>
              </p>
            ) : null}
            <p className="mt-3 text-sm text-muted">Applied on {formatDateTime(application.created_at)}.</p>
            {application.status === "applied" ? null : (
              <p className="mt-1 text-sm text-muted">Status last changed on {formatDateTime(application.status_changed_at)}.</p>
            )}

            {undecided ? (
              <div className="mt-6 space-y-3">
                {application.status === "applied" ? (
                  <ActionButton action={shortlistApplication} fields={fields}>
                    Shortlist this application
                  </ActionButton>
                ) : null}
                {filled ? (
                  <p className="text-sm">{filled} You cannot make an offer on this listing.</p>
                ) : null}
                <p className="flex flex-wrap gap-3">
                  {filled ? null : (
                    <ButtonLink href={offerLink(application.id)} variant={application.status === "applied" ? "secondary" : "primary"}>
                      Make an offer
                    </ButtonLink>
                  )}
                  <ButtonLink href={notSuccessfulLink(application.id)} variant="secondary">
                    Mark as not successful
                  </ButtonLink>
                </p>
              </div>
            ) : null}
            {application.status === "offered" ? (
              <p className="mt-6">
                <ButtonLink href={notSuccessfulLink(application.id)} variant="secondary">
                  Withdraw the offer
                </ButtonLink>
              </p>
            ) : null}
          </Card>

          <Card>
            <CardTitle>Listing</CardTitle>
            <p className="mt-3 text-sm">
              <TextLink href={listingLink(listing.id)}>{listing.title}</TextLink>
            </p>
            <p className="mt-2">
              <StatusBadge status={listing.status} labels={LISTING_STATUS} />
            </p>
            <p className="mt-2 text-sm">{placesSummary(places.total, places.accepted, places.offered)}</p>
            <p className="mt-3 text-sm">
              <TextLink href={applicationsLink({ listing: listing.id, status: "all" })}>
                See all applications for this listing
              </TextLink>
            </p>
          </Card>
        </div>

        {thread ? (
          <div className="lg:col-span-2">
            <Thread
              thread={thread}
              studentName={student.name}
              allHref={applicationLink(application.id, { messages: "all", fragment: "messages" })}
              justSent={query.notice === "message-sent"}
              stopped={cannotWrite({
                application: application.status,
                placement: placement?.status ?? null,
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
