import type { Metadata } from "next";
import { ButtonLink } from "@/components/ui/button";
import { Card, PageHeader } from "@/components/ui/display";
import { ActionForm, SubmitButton } from "@/components/ui/form";
import { requireEmployer } from "@/lib/auth/session";
import { teamHref } from "@/lib/team/links";
import { adminsUpToTwo } from "@/lib/team/queries";
import { leaveOrganisation } from "../actions";

export const metadata: Metadata = { title: "Leave your organisation" };

// Leaving takes away the person's access at once, so it gets a page of its own to confirm
// on. An organisation always needs an admin, so its only admin is told what to do first
// and given nothing to press. The database refuses them too.
export default async function LeaveOrganisationPage() {
  const { organisation, isOrganisationAdmin } = await requireEmployer();
  const onlyAdmin = isOrganisationAdmin && (await adminsUpToTwo(organisation.id)) < 2;
  const back = { href: teamHref(), label: "your team" } as const;

  if (onlyAdmin) {
    return (
      <>
        <PageHeader title="You cannot leave yet" back={back} />
        <Card className="max-w-2xl">
          <p className="text-sm">
            You are the only admin of {organisation.name}, and an organisation always needs at least one. Make a
            colleague an admin first, then you can leave.
          </p>
          <p className="mt-3 text-sm">
            If nobody else from {organisation.name} uses T-Placement, email{" "}
            <a href="mailto:contact@tplacement.co.uk" className="font-semibold text-teal-dark underline underline-offset-4">
              contact@tplacement.co.uk
            </a>{" "}
            and we will help.
          </p>
          <p className="mt-6">
            <ButtonLink href={back.href} variant="secondary">
              Back to your team
            </ButtonLink>
          </p>
        </Card>
      </>
    );
  }

  return (
    <>
      <PageHeader title={`Leave ${organisation.name}?`} back={back} />
      <Card className="max-w-2xl">
        <ActionForm action={leaveOrganisation}>
          <p className="text-sm">
            You will no longer be able to see or change anything that belongs to {organisation.name}: its listings,
            applications, placements and messages. What you have already done for it stays.
          </p>
          {isOrganisationAdmin ? (
            <p className="text-sm">Invitations you sent that nobody has accepted will stop working.</p>
          ) : null}
          <p className="text-sm">Your account stays open. You can join another organisation, or be invited back.</p>
          <div className="flex flex-wrap gap-3">
            <SubmitButton variant="danger" pendingLabel="Leaving">
              Leave organisation
            </SubmitButton>
            <ButtonLink href={back.href} variant="secondary">
              Cancel
            </ButtonLink>
          </div>
        </ActionForm>
      </Card>
    </>
  );
}
