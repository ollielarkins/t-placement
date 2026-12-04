import { Card, CardTitle } from "@/components/ui/display";
import { ActionForm, SubmitButton } from "@/components/ui/form";
import { formatDateTime } from "@/lib/format";
import { offerTitle, type Offer } from "@/lib/team/joining";
import { MY_INVITATIONS_LIMIT } from "@/lib/team/queries";
import { joinOrganisation } from "../invite/actions";

type WaitingInvitation = Offer & { token: string };

// The invitations waiting for the address the person signs in with, each with its own
// button to join. Shown above the form that sets up a new organisation, so that someone
// who was invited before they had an account joins their colleagues instead of setting
// the same organisation up a second time.
export function WaitingInvitations({ invitations, more }: { invitations: WaitingInvitation[]; more: boolean }) {
  return (
    <section aria-label={invitations.length === 1 ? "Your invitation" : "Your invitations"} className="mb-10 max-w-2xl">
      <p className="text-sm">Only join if you know who invited you.</p>
      <ul className="mt-4 space-y-4">
        {invitations.map((invitation) => (
          <li key={invitation.token}>
            <Card>
              <CardTitle>{offerTitle(invitation)}</CardTitle>
              <p className="mt-2 text-sm text-muted">
                This invitation can be used until {formatDateTime(invitation.expires_at)}.
              </p>
              <div className="mt-4">
                <ActionForm action={joinOrganisation}>
                  <input type="hidden" name="token" value={invitation.token} />
                  <SubmitButton pendingLabel="Joining">Join {invitation.organisation_name}</SubmitButton>
                </ActionForm>
              </div>
            </Card>
          </li>
        ))}
      </ul>
      {more ? (
        <p className="mt-4 text-sm text-muted">Only your {MY_INVITATIONS_LIMIT} newest invitations are shown.</p>
      ) : null}
    </section>
  );
}
