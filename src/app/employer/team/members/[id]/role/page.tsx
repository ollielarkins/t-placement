import type { Metadata } from "next";
import { forbidden, notFound } from "next/navigation";
import { ButtonLink } from "@/components/ui/button";
import { Card, Details, PageHeader } from "@/components/ui/display";
import { ActionForm, RadioField, SubmitButton } from "@/components/ui/form";
import { requireEmployer } from "@/lib/auth/session";
import { isUuid } from "@/lib/documents/files";
import { MEMBERSHIP_ROLES } from "@/lib/labels";
import { teamHref } from "@/lib/team/links";
import { getMember } from "@/lib/team/queries";
import { ROLE_HINTS, ROLES } from "@/lib/team/roles";
import { changeRole } from "../../../actions";

export const metadata: Metadata = { title: "Change a role" };

const ROLE_CHOICES = ROLES.map((role) => [role, MEMBERSHIP_ROLES[role], ROLE_HINTS[role]] as const);

// Makes a colleague an admin or a plain member. A page of its own, so that when the
// database refuses (an organisation needs at least one admin) the reason is at the top of
// a short page. Someone who is not in this organisation gives "page not found".
export default async function ChangeRolePage({ params }: PageProps<"/employer/team/members/[id]/role">) {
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
        <PageHeader title="You cannot change your own role" back={back} />
        <Card className="max-w-2xl">
          <p className="text-sm">
            Ask another admin of {organisation.name} to change it. An organisation always needs at least one admin.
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
      <PageHeader title={`Change the role of ${name}`} back={back} />
      <Card className="max-w-2xl">
        <Details
          rows={[
            ["Name", member.full_name],
            ["Email address", <span key="email" className="wrap-anywhere">{member.email}</span>],
            ["Role now", MEMBERSHIP_ROLES[member.role]],
          ]}
        />
        <div className="mt-6">
          <ActionForm action={changeRole} values={{ role: member.role }}>
            <input type="hidden" name="user_id" value={member.user_id} />
            <RadioField name="role" label="Role" options={ROLE_CHOICES} />
            <div className="flex flex-wrap gap-3">
              <SubmitButton pendingLabel="Saving">Save role</SubmitButton>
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
