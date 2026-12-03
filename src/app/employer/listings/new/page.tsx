import type { Metadata } from "next";
import { ListingFields } from "@/components/pipeline/listing-fields";
import { ButtonLink } from "@/components/ui/button";
import { Card, PageHeader } from "@/components/ui/display";
import { ActionForm, SubmitButton } from "@/components/ui/form";
import { requireEmployer } from "@/lib/auth/session";
import { getEmployerOrganisation } from "@/lib/employer/organisation";
import { newListingValues } from "@/lib/listings/form";
import { getRoutes } from "@/lib/listings/queries";
import { createListing } from "../actions";

export const metadata: Metadata = { title: "Create a listing" };

export default async function NewListingPage() {
  const { organisation: mine } = await requireEmployer();
  const [organisation, routes] = await Promise.all([getEmployerOrganisation(mine.id), getRoutes()]);

  return (
    <>
      <PageHeader
        title="Create a listing"
        lead="This saves a draft that only your organisation can see. Only the title is needed to save. To publish, a listing also needs a description, a route, a postcode and a start date."
        back={{ href: "/employer/listings", label: "listings" }}
      />
      <Card className="max-w-2xl">
        <ActionForm action={createListing} values={newListingValues(organisation)}>
          <ListingFields routes={routes} />
          <div className="flex flex-wrap gap-3">
            <SubmitButton>Save draft</SubmitButton>
            <ButtonLink href="/employer/listings" variant="secondary">
              Cancel
            </ButtonLink>
          </div>
        </ActionForm>
      </Card>
    </>
  );
}
