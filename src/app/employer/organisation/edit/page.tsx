import type { Metadata } from "next";
import { forbidden, notFound } from "next/navigation";
import { OrganisationFields } from "@/components/organisation-fields";
import { ButtonLink } from "@/components/ui/button";
import { Card, Notice, PageHeader } from "@/components/ui/display";
import { ActionForm, SubmitButton } from "@/components/ui/form";
import { requireEmployer } from "@/lib/auth/session";
import { getEmployerOrganisation } from "@/lib/employer/organisation";
import { saveOrganisation } from "../actions";

export const metadata: Metadata = { title: "Change your organisation's details" };

export default async function EditOrganisationPage() {
  const { organisation: mine, isOrganisationAdmin } = await requireEmployer();
  if (!isOrganisationAdmin) forbidden();
  const organisation = await getEmployerOrganisation(mine.id);
  if (!organisation) notFound();
  const locked = organisation.status === "verified" || organisation.status === "suspended";

  return (
    <>
      <PageHeader
        title="Change your organisation's details"
        back={{ href: "/employer/organisation", label: organisation.name }}
      />
      <Card className="max-w-2xl">
        {locked ? (
          <div className="mb-6">
            <Notice title="Your organisation's name and registration numbers are fixed">
              We verified your organisation with them. To change them, email contact@tplacement.co.uk.
            </Notice>
          </div>
        ) : null}
        <ActionForm
          action={saveOrganisation}
          values={{
            name: organisation.name,
            address_line1: organisation.address_line1 ?? "",
            town: organisation.town ?? "",
            postcode: organisation.postcode ?? "",
            region: organisation.region ?? "",
            website: organisation.website ?? "",
            sector: organisation.employer?.sector ?? "",
            size_band: organisation.employer?.size_band ?? "",
            companies_house_number: organisation.employer?.companies_house_number ?? "",
            charity_number: organisation.employer?.charity_number ?? "",
          }}
        >
          <OrganisationFields lockIdentity={locked} />
          <div className="flex flex-wrap gap-3">
            <SubmitButton>Save changes</SubmitButton>
            <ButtonLink href="/employer/organisation" variant="secondary">
              Cancel
            </ButtonLink>
          </div>
        </ActionForm>
      </Card>
    </>
  );
}
