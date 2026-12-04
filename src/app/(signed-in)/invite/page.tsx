import type { Metadata } from "next";
import type { ReactNode } from "react";
import { signOut } from "@/app/(auth)/actions";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card, Details, PageHeader } from "@/components/ui/display";
import { ActionForm, SubmitButton } from "@/components/ui/form";
import { requireUser } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/format";
import { MEMBERSHIP_ROLES } from "@/lib/labels";
import { LINK_DOES_NOT_WORK, offerTitle, tokenFrom } from "@/lib/team/joining";
import { previewInvitation } from "@/lib/team/queries";
import { ROLE_HINTS } from "@/lib/team/roles";
import { joinOrganisation } from "./actions";

export const metadata: Metadata = { title: "Join an organisation" };

// Where an invitation link leads: /invite?token=<token>. A signed-out visitor is sent to
// sign in first and comes back here (src/proxy.ts).
//
// The page shows what the invitation offers and a button to join. Opening it changes
// nothing: joining is a form post. There are three things it can say:
//   1. The link cannot be used. One message for every reason (unknown, used, cancelled,
//      replaced, run out, or not a token at all), so a link gives nothing away.
//   2. The invitation was sent to a different address from the one signed in. The page
//      says what to do and never shows the address it was sent to.
//   3. What is offered, with a button to join.
export default async function InvitePage({ searchParams }: PageProps<"/invite">) {
  const [user, query] = await Promise.all([requireUser(), searchParams]);
  const token = tokenFrom(query.token);
  const offer = token ? await previewInvitation(token) : null;

  if (!token || !offer) {
    return (
      <>
        <PageHeader title={LINK_DOES_NOT_WORK.title} />
        <Card className="max-w-2xl">
          <p className="text-sm">{LINK_DOES_NOT_WORK.body}</p>
          <p className="mt-6">
            <ButtonLink href="/" variant="secondary">
              Go to your start page
            </ButtonLink>
          </p>
        </Card>
      </>
    );
  }

  if (!offer.email_matches) {
    return (
      <>
        <PageHeader title="This invitation was sent to a different email address" />
        <Card className="max-w-2xl">
          <p className="text-sm">
            You are signed in as <strong className="wrap-anywhere">{user.email}</strong>. The invitation to join{" "}
            {offer.organisation_name} was sent to another address, so you cannot use it with this account.
          </p>
          <p className="mt-4 text-sm">
            Sign out, then open the invitation link again and sign in, or create an account, with the address the
            invitation was sent to.
          </p>
          <form action={signOut} className="mt-6">
            <Button type="submit" variant="secondary">
              Sign out
            </Button>
          </form>
        </Card>
      </>
    );
  }

  // A college's invitation to one of its students has no role in the organisation.
  const role = offer.user_role === "student" ? null : offer.membership_role;
  const rows: [label: string, value: ReactNode][] = [["Organisation", offer.organisation_name]];
  if (role) {
    rows.push([
      "Your role",
      <span key="role">
        {MEMBERSHIP_ROLES[role]}
        {/* What each role can do is written for employers' pages. */}
        {offer.organisation_type === "employer" ? <span className="mt-1 block text-muted">{ROLE_HINTS[role]}</span> : null}
      </span>,
    ]);
  }
  rows.push(
    ["You are signed in as", <span key="email" className="wrap-anywhere">{user.email}</span>],
    ["Can be used until", formatDateTime(offer.expires_at)],
  );

  return (
    <>
      <PageHeader title={offerTitle(offer)} lead="You have been invited to use T-Placement with this organisation." />
      <Card className="max-w-2xl">
        <Details rows={rows} />
        <div className="mt-6">
          <ActionForm action={joinOrganisation}>
            <p className="text-sm">Only join if you know who sent you this invitation.</p>
            <input type="hidden" name="token" value={token} />
            <SubmitButton pendingLabel="Joining">Join {offer.organisation_name}</SubmitButton>
          </ActionForm>
        </div>
      </Card>
    </>
  );
}
