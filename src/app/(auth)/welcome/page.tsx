import type { Metadata } from "next";
import { SimplePage } from "@/components/simple-page";
import { ActionForm, SubmitButton, TextField } from "@/components/ui/form";
import { getProfile, requireUser } from "@/lib/auth/session";
import { finishAccount } from "../actions";

export const metadata: Metadata = { title: "Finish creating your account" };

export default async function WelcomePage() {
  const user = await requireUser();
  const profile = await getProfile();
  return (
    <SimplePage title="Finish creating your account">
      <p className="mb-6">
        Your email address <strong>{user.email}</strong> is confirmed. Tell us your name and choose a password.
      </p>
      <ActionForm action={finishAccount} values={{ full_name: profile?.full_name ?? "" }}>
        <TextField name="full_name" label="Full name" autoComplete="name" />
        <TextField
          name="password"
          type="password"
          label="Choose a password"
          hint="At least 10 characters. Three random words is a good way to make one."
          autoComplete="new-password"
        />
        <SubmitButton>Save and continue</SubmitButton>
      </ActionForm>
    </SimplePage>
  );
}
