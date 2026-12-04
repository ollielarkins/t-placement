import type { Metadata } from "next";
import { forbidden, notFound } from "next/navigation";
import { ButtonLink } from "@/components/ui/button";
import { Card, Details, PageHeader } from "@/components/ui/display";
import { ActionForm, SubmitButton } from "@/components/ui/form";
import { requireEmployer } from "@/lib/auth/session";
import { londonDate } from "@/lib/documents/checklist";
import { isUuid } from "@/lib/documents/files";
import { formatDate } from "@/lib/format";
import { MEMBERSHIP_ROLES } from "@/lib/labels";
import { teamHref } from "@/lib/team/links";
import { getMember } from "@/lib/team/queries";
import { removeMember } from "../../../actions";

export const metadata: Metadata = { title: "Remove someone from your team" };

// Removing a colleague takes away their access at once, so it gets a page of its own to
// confirm on. Someone who is not in this organisation gives "page not found".
export default async function RemoveMemberPage({ params }: PageProps<"/employer/team/members/[id]/remove">) {
  const [{ user, organisation, isOrganisationAdmin }, { id }] = await Promise.all([requireEmployer(), params]);
  if (!isOrganisationAdmin) forbidden();
  if (!isUuid(id)) notFound();
  const member = await getMember(organisation.id, id);
  if (!member) notFound();

  const back = { href: teamHref(), label: "your team" } as const;
  const name = member.full_name || member.email;

  if (member.user_id === user.id) {
    return (
      <>
        <PageHeader title="You cannot remove yourself" back={back} />
        <Card className="max-w-2xl">
          <p className="text-sm">
            Ask another admin of {organisation.name} to remove you. An organisation always needs at least one admin.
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
      <PageHeader title={`Remove ${name} from ${organisation.name}?`} back={back} />
      <Card className="max-w-2xl">
        <Details
          rows={[
            ["Name", member.full_name],
            ["Email address", <span key="email" className="wrap-anywhere">{member.email}</span>],
            ["Role", MEMBERSHIP_ROLES[member.role]],
            ["Joined", formatDate(londonDate(member.joined_at))],
          ]}
        />
        <div className="mt-6">
          <ActionForm action={removeMember}>
            <p className="text-sm">
              They will no longer be able to see or change anything that belongs to {organisation.name}: its listings,
              applications, placements and messages. Their account stays open, and you can invite them again.
            </p>
            <input type="hidden" name="user_id" value={member.user_id} />
            <div className="flex flex-wrap gap-3">
              <SubmitButton variant="danger" pendingLabel="Removing">
                Remove from organisation
              </SubmitButton>
              <ButtonLink href={back.href} variant="secondary">
                Cancel
              </ButtonLink>
            </div>
          </ActionForm>
        </div>
      </Card>
    </>
  );
}
