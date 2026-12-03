import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FlashNotice } from "@/components/flash";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardTitle, Details, PageHeader } from "@/components/ui/display";
import { requireEmployer } from "@/lib/auth/session";
import { getEmployerOrganisation } from "@/lib/employer/organisation";
import { REGIONS, SIZE_BAND_LABELS } from "@/lib/format";
import { VERIFICATION_STATUS_BADGE } from "@/lib/labels";

export const metadata: Metadata = { title: "Your organisation" };

export default async function OrganisationPage({ searchParams }: PageProps<"/employer/organisation">) {
  const [{ organisation: mine, isOrganisationAdmin }, { notice }] = await Promise.all([requireEmployer(), searchParams]);
  const organisation = await getEmployerOrganisation(mine.id);
  if (!organisation) notFound();
  const employer = organisation.employer;
  const sizeBand = employer?.size_band as keyof typeof SIZE_BAND_LABELS | null | undefined;

  return (
    <>
      <FlashNotice notice={notice} />
      <PageHeader
        title={organisation.name}
        lead={VERIFICATION_STATUS_BADGE[organisation.status].label}
        actions={
          isOrganisationAdmin ? (
            <ButtonLink href="/employer/organisation/edit" variant="secondary">
              Change details
            </ButtonLink>
          ) : null
        }
      />
      <Card>
        <CardTitle>Details</CardTitle>
        <div className="mt-2">
          <Details
            rows={[
              ["Address", [organisation.address_line1, organisation.address_line2, organisation.town, organisation.postcode].filter(Boolean).join(", ")],
              ["Region", organisation.region ? REGIONS[organisation.region] : null],
              ["Website", organisation.website],
              ["What it does", employer?.sector],
              ["Size", sizeBand ? SIZE_BAND_LABELS[sizeBand] : null],
              ["Companies House number", employer?.companies_house_number],
              ["Registered charity number", employer?.charity_number],
            ]}
          />
        </div>
        {isOrganisationAdmin ? null : (
          <p className="mt-4 text-sm text-muted">Only your organisation&apos;s admins can change these details.</p>
        )}
      </Card>
    </>
  );
}
