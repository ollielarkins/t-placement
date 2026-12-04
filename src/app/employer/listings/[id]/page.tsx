import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FlashNotice } from "@/components/flash";
import { ActionButton } from "@/components/pipeline/action-button";
import { ListingPreview } from "@/components/pipeline/listing-preview";
import { PublishChecklist } from "@/components/pipeline/publish-checklist";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardTitle, Notice, PageHeader, StatusBadge, TextLink } from "@/components/ui/display";
import { applicationsLink } from "@/lib/applications/links";
import { requireEmployer } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/format";
import { LISTING_STATUS, LISTING_STATUS_PAUSED_BY_TPLACEMENT } from "@/lib/labels";
import { closeListingLink, deleteListingLink, editListingLink } from "@/lib/listings/links";
import { LISTING_NOTICES } from "@/lib/listings/notices";
import { databaseToday, publishChecks, readyToPublish } from "@/lib/listings/publish";
import { getListing, type Listing } from "@/lib/listings/queries";
import { applicationsCount, placesFilled } from "@/lib/listings/words";
import { isOnHold, ON_HOLD_LISTINGS } from "@/lib/organisations/hold";
import { pauseListing, publishListing } from "../actions";

export async function generateMetadata({ params }: PageProps<"/employer/listings/[id]">): Promise<Metadata> {
  const [{ organisation }, { id }] = await Promise.all([requireEmployer(), params]);
  const listing = await getListing(organisation.id, id);
  return { title: listing?.title ?? "Listing" };
}

// What each status means for students, in a sentence.
function statusMeaning(listing: Listing, today: string, organisationVerified: boolean): string {
  switch (listing.status) {
    case "draft":
      return "This is a draft. Students cannot see it yet.";
    case "live":
      // A listing can be left live while its organisation is waiting to be verified again.
      // Students only ever see the listings of verified employers.
      if (!organisationVerified) return "This listing is live, but students cannot see it until your organisation is verified.";
      return listing.closing_date && listing.closing_date < today
        ? "Students can see this listing, but the closing date has passed so they can no longer apply."
        : "Students can see this listing and apply.";
    case "paused":
      return listing.pausedByTplacement
        ? "T-Placement has paused this listing, so nobody can apply. Only T-Placement can make it live again."
        : "Nobody can apply while this listing is paused.";
    case "closed":
      // A listing that closed because every place was taken comes back, paused, if a
      // student gives up a place, unless the employer has closed it for good. A pause by
      // T-Placement outlasts the listing filling up.
      if (!listing.closed_because_full) return "Nobody else can apply. A closed listing cannot be reopened or changed.";
      return listing.heldByTplacement
        ? "Every place is taken, so nobody else can apply. T-Placement paused this listing, so if a student gives up their place, it stays paused until T-Placement makes it live again."
        : "Every place is taken, so nobody else can apply. If a student gives up their place, the listing is paused so that you can fill it again.";
  }
}

export default async function ListingPage({ params, searchParams }: PageProps<"/employer/listings/[id]">) {
  const [{ organisation }, { id }, { notice }] = await Promise.all([requireEmployer(), params, searchParams]);
  const listing = await getListing(organisation.id, id);
  if (!listing) notFound();

  const today = databaseToday();
  const checks = publishChecks(listing, organisation.status, today);
  const canPublish = readyToPublish(checks);
  // A listing T-Placement paused waits for T-Placement, not for the employer.
  const waitingToGoLive = listing.status === "draft" || (listing.status === "paused" && !listing.pausedByTplacement);
  const fields = { listing_id: listing.id };
  const filled = placesFilled(listing.places, listing.applications.accepted);
  // While the organisation is on hold, students still read its published listings as they
  // are, so they cannot be changed. Drafts can.
  const heldAsItIs = listing.status !== "draft" && isOnHold(organisation);

  return (
    <>
      <FlashNotice notice={notice} messages={LISTING_NOTICES} />
      <PageHeader title={listing.title} back={{ href: "/employer/listings", label: "listings" }} />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <ListingPreview listing={listing} organisationName={organisation.name} />
        </div>

        <div className="space-y-6">
          <Card>
            <CardTitle>Status</CardTitle>
            <p className="mt-3">
              <StatusBadge
                status={listing.status}
                labels={listing.pausedByTplacement ? LISTING_STATUS_PAUSED_BY_TPLACEMENT : LISTING_STATUS}
              />
            </p>
            <p className="mt-3 text-sm">{statusMeaning(listing, today, organisation.status === "verified")}</p>
            {listing.heldByTplacement ? (
              <p className="mt-2 text-sm">
                To ask about it, email{" "}
                <a href="mailto:contact@tplacement.co.uk" className="font-semibold text-teal-dark underline underline-offset-4">
                  contact@tplacement.co.uk
                </a>
                .
              </p>
            ) : null}
            {listing.status === "live" && organisation.status !== "verified" ? (
              <p className="mt-2 text-sm">
                <TextLink href="/employer/organisation/verification">See what we need from you</TextLink>
              </p>
            ) : null}
            {/* A listing closes by itself once every place is taken, whether by a student
                accepting the last one or by lowering the places to those already taken. */}
            {filled && listing.status !== "draft" ? (
              <p className="mt-2 text-sm font-semibold text-navy">{filled}</p>
            ) : null}
            {listing.published_at ? (
              <p className="mt-2 text-sm text-muted">First published on {formatDateTime(listing.published_at)}.</p>
            ) : null}

            {waitingToGoLive ? (
              <div className="mt-6">
                <h3 className="text-base font-semibold">
                  {listing.status === "draft" ? "Before you can publish" : "Before you can publish again"}
                </h3>
                <div className="mt-3">
                  <PublishChecklist checks={checks} />
                </div>
                {organisation.status === "verified" ? null : (
                  <div className="mt-4">
                    <Notice tone="warning" title="You cannot publish yet">
                      We check every employer before students can see their listings.{" "}
                      <TextLink href="/employer/organisation/verification">See what we need from you</TextLink>
                    </Notice>
                  </div>
                )}
              </div>
            ) : null}

            {listing.status === "closed" && listing.closed_because_full ? (
              <p className="mt-6">
                <ButtonLink href={closeListingLink(listing.id)} variant="secondary">
                  Close for good
                </ButtonLink>
              </p>
            ) : null}

            {listing.status === "closed" ? null : (
              <div className="mt-6 space-y-3">
                {waitingToGoLive && canPublish ? (
                  <ActionButton action={publishListing} fields={fields}>
                    {listing.status === "draft" ? "Publish listing" : "Publish listing again"}
                  </ActionButton>
                ) : null}
                {listing.status === "live" ? (
                  <ActionButton action={pauseListing} fields={fields} variant="secondary">
                    Pause listing
                  </ActionButton>
                ) : null}
                {heldAsItIs ? <p className="text-sm">{ON_HOLD_LISTINGS}</p> : null}
                <p className="flex flex-wrap gap-3">
                  {heldAsItIs ? null : (
                    <ButtonLink href={editListingLink(listing.id)} variant="secondary">
                      Change listing
                    </ButtonLink>
                  )}
                  {listing.status === "draft" ? (
                    <ButtonLink href={deleteListingLink(listing.id)} variant="secondary">
                      Delete draft
                    </ButtonLink>
                  ) : (
                    <ButtonLink href={closeListingLink(listing.id)} variant="secondary">
                      Close listing
                    </ButtonLink>
                  )}
                </p>
              </div>
            )}
          </Card>

          <Card>
            <CardTitle>Applications</CardTitle>
            <p className="mt-3 text-sm">{applicationsCount(listing.applications.total, listing.applications.fresh)}</p>
            {listing.applications.total > 0 ? (
              <p className="mt-3 text-sm">
                <TextLink href={applicationsLink({ listing: listing.id, status: "all" })}>
                  See the applications for this listing
                </TextLink>
              </p>
            ) : null}
          </Card>
        </div>
      </div>
    </>
  );
}
