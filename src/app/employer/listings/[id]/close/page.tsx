import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { HiddenFields } from "@/components/pipeline/action-button";
import { ButtonLink } from "@/components/ui/button";
import { Card, PageHeader } from "@/components/ui/display";
import { ActionForm, SubmitButton } from "@/components/ui/form";
import { requireEmployer } from "@/lib/auth/session";
import { listingLink } from "@/lib/listings/links";
import { getListing } from "@/lib/listings/queries";
import { applicationsCount } from "@/lib/listings/words";
import { closeListing } from "../../actions";

export const metadata: Metadata = { title: "Close a listing" };

// Closing cannot be undone, so it is confirmed here rather than done from a button on the
// listing page.
export default async function CloseListingPage({ params }: PageProps<"/employer/listings/[id]/close">) {
  const [{ organisation }, { id }] = await Promise.all([requireEmployer(), params]);
  const listing = await getListing(organisation.id, id);
  if (!listing) notFound();
  // Only a live or paused listing can be closed, or one that closed because every place was
  // taken and would come back if a place came free. For anything else, show where it stands.
  const full = listing.status === "closed" && listing.closed_because_full;
  if (listing.status !== "live" && listing.status !== "paused" && !full) redirect(listingLink(listing.id));

  return (
    <>
      <PageHeader title={full ? "Close this listing for good?" : "Close this listing?"} lead={listing.title} back={{ href: listingLink(listing.id), label: "the listing" }} />
      <Card className="max-w-2xl">
        <div className="space-y-3 text-base">
          <p className="font-semibold text-navy">Closing is final. A closed listing cannot be reopened or changed.</p>
          {full ? (
            <p>Every place is taken. Closed for good, the listing stays closed even if a student gives up their place.</p>
          ) : (
            <p>Nobody else will be able to apply.</p>
          )}
          <p>
            {listing.applications.total === 0
              ? "This listing has no applications."
              : `This listing has ${applicationsCount(listing.applications.total, listing.applications.fresh)}. Closing does not change them: you can still answer them.`}
          </p>
          {listing.status === "live" ? (
            <p>If you only want to stop new applications for now, go back and pause the listing instead.</p>
          ) : null}
        </div>
        <div className="mt-6">
          <ActionForm action={closeListing}>
            <HiddenFields fields={{ listing_id: listing.id }} />
            <div className="flex flex-wrap gap-3">
              <SubmitButton variant="danger">{full ? "Close for good" : "Close listing"}</SubmitButton>
              <ButtonLink href={listingLink(listing.id)} variant="secondary">
                Cancel
              </ButtonLink>
            </div>
          </ActionForm>
        </div>
      </Card>
    </>
  );
}
