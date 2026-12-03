import type { Metadata } from "next";
import { AppFrame } from "@/components/app-frame";
import { FlashNotice } from "@/components/flash";
import { Card, CardTitle, PageHeader, TextLink } from "@/components/ui/display";
import { ActionForm, SubmitButton, TextField } from "@/components/ui/form";
import { getProfile, requireUser } from "@/lib/auth/session";
import { changePassword, saveMyDetails } from "./actions";

export const metadata: Metadata = { title: "Your account" };

export default async function AccountPage({ searchParams }: PageProps<"/account">) {
  const user = await requireUser();
  const [profile, { notice }] = await Promise.all([getProfile(), searchParams]);

  return (
    <AppFrame email={user.email}>
      <FlashNotice notice={notice} />
      <PageHeader title="Your account" lead={`You sign in as ${user.email}`} back={{ href: "/", label: "your start page" }} />
      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardTitle>Your name</CardTitle>
          <div className="mt-4">
            <ActionForm
              action={saveMyDetails}
              values={{ full_name: profile?.full_name ?? "", preferred_name: profile?.preferred_name ?? "" }}
            >
              <TextField name="full_name" label="Full name" autoComplete="name" />
              <TextField
                name="preferred_name"
                label="What should we call you?"
                hint="If it is different from your full name."
                optional
                autoComplete="nickname"
              />
              <SubmitButton>Save name</SubmitButton>
            </ActionForm>
          </div>
        </Card>
        <Card>
          <CardTitle>Change your password</CardTitle>
          <div className="mt-4">
            <ActionForm action={changePassword}>
              <TextField name="current_password" type="password" label="Current password" autoComplete="current-password" />
              <TextField
                name="password"
                type="password"
                label="New password"
                hint="At least 10 characters."
                autoComplete="new-password"
              />
              <SubmitButton>Change password</SubmitButton>
            </ActionForm>
          </div>
          <p className="mt-6 text-sm">
            Forgotten it, or never set one? Sign out, then use{" "}
            <TextLink href="/forgot-password">reset your password</TextLink>.
          </p>
        </Card>
      </div>
    </AppFrame>
  );
}
