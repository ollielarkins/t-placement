import type { Metadata } from "next";
import { forbidden, notFound, redirect } from "next/navigation";
import { OrganisationFields } from "@/components/organisation-fields";
import { ButtonLink } from "@/components/ui/button";
import { Card, Details, Notice, PageHeader } from "@/components/ui/display";
import { ActionForm, SubmitButton } from "@/components/ui/form";
import { requireEmployer } from "@/lib/auth/session";
import { getEmployerOrganisation } from "@/lib/employer/organisation";
import { isOnHold } from "@/lib/organisations/hold";
import { saveOrganisation } from "../actions";

export const metadata: Metadata = { title: "Change your organisation's details" };

export default async function EditOrganisationPage() {
  const { organisation: mine, isOrganisationAdmin } = await requireEmployer();
  if (!isOrganisationAdmin) forbidden();
  // While the organisation is on hold its details cannot be changed. Its page says so.
  if (isOnHold(mine)) redirect("/employer/organisation");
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
          // Shown as text, not as boxes, and not sent with the form: once we have checked an
          // organisation the database refuses a change to any of these three.
          <div className="mb-6 rounded-md border border-line bg-offwhite px-4 py-3">
            <h2 className="text-base font-semibold">Details we have checked</h2>
            <Details
              rows={[
                ["Organisation name", organisation.name],
                ["Companies House number", organisation.employer?.companies_house_number],
                ["Registered charity number", organisation.employer?.charity_number],
              ]}
            />
            <p className="mt-2 text-sm">
              You cannot change these here because we checked your organisation with them. To change one, email{" "}
              <a href="mailto:contact@tplacement.co.uk" className="font-semibold text-teal-dark underline underline-offset-4">
                contact@tplacement.co.uk
              </a>
              .
            </p>
          </div>
        ) : (
          // While we have not verified an organisation, a new name or number means its
          // documents have to be checked again: the database clears our checks.
          <div className="mb-6">
            <Notice title="A new name or number means we check your documents again">
              If you change your organisation&apos;s name, Companies House number or charity number, any documents we
              have checked go back to waiting for us to check them.
            </Notice>
          </div>
        )}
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
