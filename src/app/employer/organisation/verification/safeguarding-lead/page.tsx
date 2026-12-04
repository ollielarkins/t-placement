import type { Metadata } from "next";
import { forbidden, notFound } from "next/navigation";
import { ButtonLink } from "@/components/ui/button";
import { Card, PageHeader } from "@/components/ui/display";
import { ActionForm, SubmitButton, TextField } from "@/components/ui/form";
import { requireEmployer } from "@/lib/auth/session";
import { getVerification } from "@/lib/documents/queries";
import { saveSafeguardingLead } from "../actions";

export const metadata: Metadata = { title: "Safeguarding lead" };

export default async function SafeguardingLeadPage() {
  const { organisation: mine, isOrganisationAdmin } = await requireEmployer();
  if (!isOrganisationAdmin) forbidden();
  const organisation = await getVerification(mine.id);
  if (!organisation) notFound();
  const employer = organisation.employer;

  return (
    <>
      <PageHeader
        title="Safeguarding lead"
        lead="The person colleges and T-Placement contact about a student's safety or welfare."
        back={{ href: "/employer/organisation/verification", label: "checks and documents" }}
      />
      <Card className="max-w-2xl">
        <ActionForm
          action={saveSafeguardingLead}
          values={{
            safeguarding_lead_name: employer?.safeguarding_lead_name ?? "",
            safeguarding_lead_email: employer?.safeguarding_lead_email ?? "",
            safeguarding_lead_phone: employer?.safeguarding_lead_phone ?? "",
          }}
        >
          <TextField name="safeguarding_lead_name" label="Full name" autoComplete="off" maxLength={200} />
          <TextField
            name="safeguarding_lead_email"
            type="email"
            label="Email address"
            hint="An address this person reads themselves."
            autoComplete="off"
            maxLength={254}
          />
          <TextField
            name="safeguarding_lead_phone"
            type="tel"
            label="Phone number"
            optional
            autoComplete="off"
            maxLength={30}
            width="max-w-sm"
          />
          <div className="flex flex-wrap gap-3">
            <SubmitButton>Save safeguarding lead</SubmitButton>
            <ButtonLink href="/employer/organisation/verification" variant="secondary">
              Cancel
            </ButtonLink>
          </div>
        </ActionForm>
      </Card>
    </>
  );
}
