import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FlashNotice } from "@/components/flash";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardTitle, Details, PageHeader, StatusBadge, TextLink } from "@/components/ui/display";
import { requireEmployer } from "@/lib/auth/session";
import { getEmployerOrganisation } from "@/lib/employer/organisation";
import { REGIONS, SIZE_BAND_LABELS } from "@/lib/format";
import { VERIFICATION_STATUS_BADGE } from "@/lib/labels";
import { isOnHold } from "@/lib/organisations/hold";

export const metadata: Metadata = { title: "Your organisation" };

export default async function OrganisationPage({ searchParams }: PageProps<"/employer/organisation">) {
  const [{ organisation: mine, isOrganisationAdmin }, { notice }] = await Promise.all([requireEmployer(), searchParams]);
  const organisation = await getEmployerOrganisation(mine.id);
  if (!organisation) notFound();
  const employer = organisation.employer;
  const sizeBand = employer?.size_band as keyof typeof SIZE_BAND_LABELS | null | undefined;
  // Students and colleges read these details, so they stay as they are while the
  // organisation is on hold.
  const onHold = isOnHold(mine);

  return (
    <>
      <FlashNotice notice={notice} />
      <PageHeader
        title={organisation.name}
        lead={VERIFICATION_STATUS_BADGE[organisation.status].label}
        actions={
          isOrganisationAdmin && !onHold ? (
            <ButtonLink href="/employer/organisation/edit" variant="secondary">
              Change details
            </ButtonLink>
          ) : null
        }
      />
      <Card className="mb-6">
        <CardTitle>Checks and documents</CardTitle>
        <p className="mt-3">
          <StatusBadge status={organisation.status} labels={VERIFICATION_STATUS_BADGE} />
        </p>
        {organisation.status === "verified" ? null : (
          <p className="mt-3 text-sm">
            Before students can see your listings we need a safeguarding lead, your employer&apos;s liability
            insurance and a risk assessment.
          </p>
        )}
        <p className="mt-3 text-sm">
          <TextLink href="/employer/organisation/verification">See your checks and documents</TextLink>
        </p>
      </Card>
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
        {onHold ? (
          <p className="mt-4 text-sm">
            These details cannot be changed while your organisation is not verified. To ask about them, email{" "}
            <a href="mailto:contact@tplacement.co.uk" className="font-semibold text-teal-dark underline underline-offset-4">
              contact@tplacement.co.uk
            </a>
            .
          </p>
        ) : isOrganisationAdmin ? null : (
          <p className="mt-4 text-sm text-muted">Only your organisation&apos;s admins can change these details.</p>
        )}
      </Card>
    </>
  );
}
