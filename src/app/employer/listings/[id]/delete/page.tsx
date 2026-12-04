import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { HiddenFields } from "@/components/pipeline/action-button";
import { ButtonLink } from "@/components/ui/button";
import { Card, PageHeader } from "@/components/ui/display";
import { ActionForm, SubmitButton } from "@/components/ui/form";
import { requireEmployer } from "@/lib/auth/session";
import { listingLink } from "@/lib/listings/links";
import { getListing } from "@/lib/listings/queries";
import { deleteListing } from "../../actions";

export const metadata: Metadata = { title: "Delete a draft" };

// Deleting cannot be undone, so it is confirmed here. Only a draft can be deleted: once a
// listing has been published it is closed instead, so its applications are kept.
export default async function DeleteListingPage({ params }: PageProps<"/employer/listings/[id]/delete">) {
  const [{ organisation }, { id }] = await Promise.all([requireEmployer(), params]);
  const listing = await getListing(organisation.id, id);
  if (!listing) notFound();
  if (listing.status !== "draft") redirect(listingLink(listing.id));

  return (
    <>
      <PageHeader title="Delete this draft?" lead={listing.title} back={{ href: listingLink(listing.id), label: "the listing" }} />
      <Card className="max-w-2xl">
        <p className="text-base font-semibold text-navy">This cannot be undone.</p>
        <p className="mt-3 text-base">The draft and everything written in it will be removed.</p>
        <div className="mt-6">
          <ActionForm action={deleteListing}>
            <HiddenFields fields={{ listing_id: listing.id }} />
            <div className="flex flex-wrap gap-3">
              <SubmitButton variant="danger">Delete draft</SubmitButton>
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
