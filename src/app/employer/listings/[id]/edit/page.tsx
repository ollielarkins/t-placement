import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { HiddenFields } from "@/components/pipeline/action-button";
import { ListingFields } from "@/components/pipeline/listing-fields";
import { ButtonLink } from "@/components/ui/button";
import { Card, Notice, PageHeader } from "@/components/ui/display";
import { ActionForm, SubmitButton } from "@/components/ui/form";
import { requireEmployer } from "@/lib/auth/session";
import { listingFormValues } from "@/lib/listings/form";
import { listingLink } from "@/lib/listings/links";
import { getListing, getRoutes } from "@/lib/listings/queries";
import { isOnHold } from "@/lib/organisations/hold";
import { saveListing } from "../../actions";

export const metadata: Metadata = { title: "Change a listing" };

export default async function EditListingPage({ params }: PageProps<"/employer/listings/[id]/edit">) {
  const [{ organisation }, { id }] = await Promise.all([requireEmployer(), params]);
  const [listing, routes] = await Promise.all([getListing(organisation.id, id), getRoutes()]);
  if (!listing) notFound();
  // A closed listing cannot be changed, and nor can a published one while the organisation is
  // on hold (students read it). Its page says so.
  if (listing.status === "closed" || (listing.status !== "draft" && isOnHold(organisation))) redirect(listingLink(listing.id));

  return (
    <>
      <PageHeader title="Change this listing" back={{ href: listingLink(listing.id), label: listing.title }} />
      <Card className="max-w-2xl">
        {listing.status === "live" ? (
          <div className="mb-6">
            <Notice title="This listing is live">
              Students see your changes as soon as you save, so it has to stay complete. To take something out while
              you work on it, pause the listing first.
            </Notice>
          </div>
        ) : null}
        <ActionForm action={saveListing} values={listingFormValues(listing)}>
          <ListingFields routes={routes} />
          <HiddenFields fields={{ listing_id: listing.id }} />
          <div className="flex flex-wrap gap-3">
            <SubmitButton>Save changes</SubmitButton>
            <ButtonLink href={listingLink(listing.id)} variant="secondary">
              Cancel
            </ButtonLink>
          </div>
        </ActionForm>
      </Card>
    </>
  );
}
