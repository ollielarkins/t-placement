import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { FlashNotice } from "@/components/flash";
import { CopyLink } from "@/components/trust/copy-link";
import { Pager } from "@/components/trust/pager";
import { Card, CardTitle, Notice, PageHeader, Table, Td, TextLink } from "@/components/ui/display";
import { ActionForm, RadioField, SubmitButton, TextField } from "@/components/ui/form";
import { pageNumber } from "@/lib/admin/paging";
import { requireEmployer } from "@/lib/auth/session";
import { londonDate } from "@/lib/documents/checklist";
import { isUuid } from "@/lib/documents/files";
import { siteOrigin } from "@/lib/env";
import { formatDate, formatDateTime } from "@/lib/format";
import { MEMBERSHIP_ROLES } from "@/lib/labels";
import { hasExpired, invitationLink, sendInstruction, whyCannotInvite } from "@/lib/team/invitations";
import { cancelInvitationHref, changeRoleHref, leaveOrganisationHref, removeMemberHref, teamHref } from "@/lib/team/links";
import { TEAM_NOTICES } from "@/lib/team/notices";
import { adminsUpToTwo, listInvitations, listMembers, MEMBERS_PER_PAGE } from "@/lib/team/queries";
import { ROLE_HINTS, ROLES } from "@/lib/team/roles";
import { inviteSomeone } from "./actions";

export const metadata: Metadata = { title: "Team" };

const ROLE_CHOICES = ROLES.map((role) => [role, MEMBERSHIP_ROLES[role], ROLE_HINTS[role]] as const);

// Who is in the organisation. Every member sees the list, with the address each person
// signs in with, because two people can share a name. The organisation's admins can also
// invite someone, see the invitations nobody has accepted yet, change a colleague's role
// and remove a colleague. Everything an admin can press leads to a small page of its own,
// and so does the link everyone has for leaving the organisation.
export default async function TeamPage({ searchParams }: PageProps<"/employer/team">) {
  const [{ user, organisation, isOrganisationAdmin }, query] = await Promise.all([requireEmployer(), searchParams]);
  const page = pageNumber(query.page);
  const [{ members, total }, invitations, admins] = await Promise.all([
    listMembers(organisation.id, page),
    // Only admins can read invitations. Nobody else is shown that part of the page.
    isOrganisationAdmin ? listInvitations(organisation.id) : Promise.resolve([]),
    // An organisation is left with no admin when its only admin's account is deleted.
    // Its members are then told who can put that right.
    isOrganisationAdmin ? Promise.resolve(1) : adminsUpToTwo(organisation.id),
  ]);
  // A page number past the end of the list (an old link, or the list got shorter).
  if (members.length === 0 && page > 1) redirect(teamHref());

  const origin = siteOrigin();
  const now = new Date();
  // Only a verified organisation can invite anyone. Until then its admins are told why.
  const cannotInvite = whyCannotInvite(organisation.status);
  // Straight after inviting someone the address carries the invitation's id, and the page
  // shows its link at the top. Only an invitation of this organisation is ever found here.
  const justInvited = isUuid(query.invited)
    ? invitations.find((invitation) => invitation.id === query.invited && !hasExpired(invitation.expires_at, now))
    : undefined;

  return (
    <>
      <FlashNotice notice={query.notice} messages={TEAM_NOTICES} />
      <PageHeader title="Team" lead={`The people who can use T-Placement for ${organisation.name}.`} />

      {justInvited ? (
        // The link sits under the message, not inside it: the message is read out by screen
        // readers when it appears, and a long address read aloud helps nobody. The two are
        // one named part of the page, so someone using a screen reader can go straight to it.
        <section aria-label="New invitation" className="mb-8 max-w-2xl space-y-3">
          <Notice tone="success" title={`The invitation for ${justInvited.email} is ready`}>
            <p>{sendInstruction(justInvited.email, justInvited.expires_at)}</p>
            <p className="mt-1">We have not emailed it. Sending it is up to you.</p>
          </Notice>
          <CopyLink link={invitationLink(origin, justInvited.token)} describedAs={justInvited.email} />
        </section>
      ) : null}

      <h2 className="mb-2 text-xl font-semibold">People</h2>
      <p className="mb-4 max-w-2xl text-sm text-muted">
        Members can manage listings, applications, placements and messages. Admins can also invite and remove people,
        change roles, and change your organisation&apos;s details and documents.
      </p>
      <Table
        caption="People in your organisation, in the order they joined"
        head={["Name", "Email address", "Role", "Joined", ...(isOrganisationAdmin ? ["Action"] : [])]}
      >
        {members.map((member) => {
          const isYou = member.user_id === user.id;
          const name = member.full_name || member.email;
          return (
            <tr key={member.user_id}>
              <Td>
                {member.full_name || <span className="text-muted">No name given</span>}
                {isYou ? <span className="text-muted"> (you)</span> : null}
              </Td>
              <Td className="min-w-52 wrap-anywhere">{member.email}</Td>
              <Td>{MEMBERSHIP_ROLES[member.role]}</Td>
              <Td className="whitespace-nowrap">{formatDate(londonDate(member.joined_at))}</Td>
              {isOrganisationAdmin ? (
                <Td>
                  {/* Nobody changes their own role or removes themselves: the database refuses both. */}
                  {isYou ? null : (
                    <ul className="space-y-2 whitespace-nowrap">
                      <li>
                        <TextLink href={changeRoleHref(member.user_id)}>
                          Change role<span className="sr-only"> of {name}</span>
                        </TextLink>
                      </li>
                      <li>
                        <TextLink href={removeMemberHref(member.user_id)}>
                          Remove<span className="sr-only"> {name}</span>
                        </TextLink>
                      </li>
                    </ul>
                  )}
                </Td>
              ) : null}
            </tr>
          );
        })}
      </Table>
      <Pager
        page={page}
        perPage={MEMBERS_PER_PAGE}
        total={total}
        one="person"
        many="people"
        hrefFor={(to) => teamHref({ page: to })}
      />

      {isOrganisationAdmin ? (
        <>
          {cannotInvite ? (
            <div className="mt-10 max-w-2xl">
              <Notice title={cannotInvite}>
                <TextLink href="/employer/organisation/verification">See your organisation&apos;s checks</TextLink>
              </Notice>
            </div>
          ) : (
            <Card className="mt-10 max-w-2xl">
              <CardTitle>Invite someone</CardTitle>
              <p className="mt-2 text-sm">
                We do not email invitations yet. When you invite someone you get a link to send to them yourself.
              </p>
              <div className="mt-4">
                <ActionForm action={inviteSomeone} values={{ role: "member" }}>
                  <TextField
                    name="email"
                    type="email"
                    label="Email address"
                    hint="The address they will sign in with. The invitation only works for this address."
                    autoComplete="off"
                    maxLength={254}
                  />
                  <RadioField name="role" label="Role" options={ROLE_CHOICES} />
                  <SubmitButton pendingLabel="Creating">Create invitation</SubmitButton>
                </ActionForm>
              </div>
            </Card>
          )}

          <h2 id="invitations" className="mb-4 mt-10 scroll-mt-6 text-xl font-semibold">
            Invitations waiting
          </h2>
          {invitations.length === 0 ? (
            <p className="text-sm">No invitations are waiting to be accepted.</p>
          ) : (
            <Table
              caption="Invitations nobody has accepted yet, newest first"
              head={["Email address", "Role", "Can be used until", "Invitation link", "Action"]}
            >
              {invitations.map((invitation) => {
                const expired = hasExpired(invitation.expires_at, now);
                return (
                  <tr key={invitation.id}>
                    <Td className="min-w-52 wrap-anywhere">{invitation.email}</Td>
                    <Td>{invitation.membership_role ? MEMBERSHIP_ROLES[invitation.membership_role] : null}</Td>
                    <Td>
                      {expired ? (
                        <span className="font-semibold text-alert">Expired on {formatDateTime(invitation.expires_at)}</span>
                      ) : (
                        formatDateTime(invitation.expires_at)
                      )}
                    </Td>
                    <Td className="min-w-64">
                      {expired ? (
                        "This link no longer works. Invite them again to make a new one."
                      ) : (
                        <CopyLink link={invitationLink(origin, invitation.token)} describedAs={invitation.email} />
                      )}
                    </Td>
                    <Td className="whitespace-nowrap">
                      <TextLink href={cancelInvitationHref(invitation.id)}>
                        Cancel<span className="sr-only"> the invitation to {invitation.email}</span>
                      </TextLink>
                    </Td>
                  </tr>
                );
              })}
            </Table>
          )}
        </>
      ) : (
        <div className="mt-8">
          <Notice title="Only your organisation's admins can invite people, change roles and remove people">
            {admins === 0 ? (
              <p>
                {organisation.name} has no admin at the moment, and T-Placement has been told. If you should be its
                admin, email{" "}
                <a href="mailto:contact@tplacement.co.uk" className="font-semibold underline underline-offset-4">
                  contact@tplacement.co.uk
                </a>
                .
              </p>
            ) : null}
          </Notice>
        </div>
      )}

      <p className="mt-10 max-w-2xl text-sm">
        No longer working for {organisation.name}? <TextLink href={leaveOrganisationHref()}>Leave this organisation</TextLink>
      </p>
    </>
  );
}
