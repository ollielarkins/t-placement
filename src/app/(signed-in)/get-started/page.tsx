import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { FlashNotice } from "@/components/flash";
import { OrganisationFields } from "@/components/organisation-fields";
import { Card, Notice, PageHeader } from "@/components/ui/display";
import { ActionForm, SubmitButton } from "@/components/ui/form";
import { getMembership, getProfile, homeFor, requireUser } from "@/lib/auth/session";
import { listMyInvitations } from "@/lib/team/queries";
import { createOrganisation } from "./actions";
import { WaitingInvitations } from "./invitations";

export const metadata: Metadata = { title: "Set up your organisation" };

// For someone who has an account but no organisation yet. They either join one they have
// been invited to, or set up a new one.
export default async function GetStartedPage({ searchParams }: PageProps<"/get-started">) {
  await requireUser();
  const [profile, membership, { notice }] = await Promise.all([getProfile(), getMembership(), searchParams]);
  const home = homeFor(profile?.role ?? null, Boolean(membership));
  if (home !== "/get-started") redirect(home);

  const { invitations, more } = await listMyInvitations();
  const invited = invitations.length > 0;

  return (
    <>
      <FlashNotice notice={notice} />
      {invited ? (
        <>
          <PageHeader
            title="Join your organisation"
            lead={
              invitations.length === 1
                ? "You have an invitation waiting. If it is from the organisation you work for, join it. Do not set the organisation up a second time."
                : `You have ${invitations.length} invitations waiting. If one is from the organisation you work for, join it. Do not set the organisation up a second time.`
            }
          />
          <WaitingInvitations invitations={invitations} more={more} />
          <h2 className="text-xl font-semibold">Or set up a new organisation</h2>
          <p className="mb-6 mt-2 max-w-2xl text-sm text-muted">
            Only do this if the organisation you work for has not invited you. You will be its first admin and can
            invite colleagues afterwards.
          </p>
        </>
      ) : (
        <PageHeader
          title="Set up your organisation"
          lead="Tell us about the organisation that will offer placements. You will be its first admin and can invite colleagues afterwards."
        />
      )}
      <div className="grid gap-8 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <ActionForm action={createOrganisation}>
            <OrganisationFields />
            <SubmitButton>Set up organisation</SubmitButton>
          </ActionForm>
        </Card>
        <div className="space-y-4">
          <Notice title="Has a colleague already set it up?">
            Ask them to invite you, then use the link they send. Do not set up the same organisation twice.
          </Notice>
          <Notice title="What happens next">
            We check every employer before students can see their listings. After this step we will ask
            for your safeguarding contact, your employer&apos;s liability insurance and a risk assessment.
          </Notice>
        </div>
      </div>
    </>
  );
}
