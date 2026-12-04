import type { Metadata } from "next";
import { forbidden, notFound } from "next/navigation";
import { ButtonLink } from "@/components/ui/button";
import { Card, Details, PageHeader } from "@/components/ui/display";
import { ActionForm, SubmitButton } from "@/components/ui/form";
import { requireEmployer } from "@/lib/auth/session";
import { isUuid } from "@/lib/documents/files";
import { formatDateTime } from "@/lib/format";
import { MEMBERSHIP_ROLES } from "@/lib/labels";
import { hasExpired } from "@/lib/team/invitations";
import { teamHref } from "@/lib/team/links";
import { getInvitation } from "@/lib/team/queries";
import { cancelInvitation } from "../../../actions";

export const metadata: Metadata = { title: "Cancel an invitation" };

// Cancelling an invitation stops a link that may already have been sent to someone, so it
// gets a page of its own to confirm on. An id that is not one of this organisation's
// invitations gives "page not found".
export default async function CancelInvitationPage({ params }: PageProps<"/employer/team/invitations/[id]/cancel">) {
  const [{ organisation, isOrganisationAdmin }, { id }] = await Promise.all([requireEmployer(), params]);
  if (!isOrganisationAdmin) forbidden();
  if (!isUuid(id)) notFound();
  const invitation = await getInvitation(organisation.id, id);
  if (!invitation) notFound();

  const back = { href: teamHref(), label: "your team" } as const;

  if (invitation.accepted_at) {
    return (
      <>
        <PageHeader title="This invitation has already been accepted" back={back} />
        <Card className="max-w-2xl">
          <p className="text-sm">
            {invitation.email} has joined {organisation.name}, so there is nothing to cancel. You can change their role or
            remove them from your team.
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

  const expired = hasExpired(invitation.expires_at);

  return (
    <>
      <PageHeader title={`Cancel the invitation to ${invitation.email}?`} back={back} />
      <Card className="max-w-2xl">
        <Details
          rows={[
            ["Email address", <span key="email" className="wrap-anywhere">{invitation.email}</span>],
            ["Role", invitation.membership_role ? MEMBERSHIP_ROLES[invitation.membership_role] : null],
            [expired ? "Expired on" : "Can be used until", formatDateTime(invitation.expires_at)],
          ]}
        />
        <div className="mt-6">
          <ActionForm action={cancelInvitation}>
            <p className="text-sm">
              {expired
                ? "The link has already stopped working. Cancelling takes the invitation off your list."
                : "The link will stop working, even if you have already sent it. You can invite them again afterwards."}
            </p>
            <input type="hidden" name="invitation_id" value={invitation.id} />
            <div className="flex flex-wrap gap-3">
              <SubmitButton variant="danger" pendingLabel="Cancelling">
                Cancel this invitation
              </SubmitButton>
              <ButtonLink href={back.href} variant="secondary">
                Keep it
              </ButtonLink>
            </div>
          </ActionForm>
        </div>
      </Card>
    </>
  );
}
