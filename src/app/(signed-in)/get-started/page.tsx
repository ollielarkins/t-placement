import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AppFrame } from "@/components/app-frame";
import { FlashNotice } from "@/components/flash";
import { OrganisationFields } from "@/components/organisation-fields";
import { Card, Notice, PageHeader } from "@/components/ui/display";
import { ActionForm, SubmitButton } from "@/components/ui/form";
import { getMembership, getProfile, homeFor, requireUser } from "@/lib/auth/session";
import { createOrganisation } from "./actions";

export const metadata: Metadata = { title: "Set up your organisation" };

// For someone who has an account but no organisation yet.
export default async function GetStartedPage({ searchParams }: PageProps<"/get-started">) {
  const user = await requireUser();
  const [profile, membership, { notice }] = await Promise.all([getProfile(), getMembership(), searchParams]);
  const home = homeFor(profile?.role ?? null, Boolean(membership));
  if (home !== "/get-started") redirect(home);

  return (
    <AppFrame email={user.email}>
      <FlashNotice notice={notice} />
      <PageHeader
        title="Set up your organisation"
        lead="Tell us about the organisation that will offer placements. You will be its first admin and can invite colleagues afterwards."
      />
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
            We check every employer before students can see their placements. After this step we will ask
            for your safeguarding contact, your employer&apos;s liability insurance and a risk assessment.
          </Notice>
        </div>
      </div>
    </AppFrame>
  );
}
