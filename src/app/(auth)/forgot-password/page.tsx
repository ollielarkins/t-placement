import type { Metadata } from "next";
import { SimplePage } from "@/components/simple-page";
import { TextLink } from "@/components/ui/display";
import { ActionForm, SubmitButton, TextField } from "@/components/ui/form";
import { requestPasswordReset } from "../actions";

export const metadata: Metadata = { title: "Reset your password" };

export default function ForgotPasswordPage() {
  return (
    <SimplePage title="Reset your password">
      <p className="mb-6">Enter the email address you signed up with. We will email you a link to choose a new password.</p>
      <ActionForm action={requestPasswordReset}>
        <TextField name="email" type="email" label="Email address" autoComplete="email" />
        <SubmitButton>Email me a link</SubmitButton>
      </ActionForm>
      <p className="mt-8 text-sm">
        <TextLink href="/sign-in">Back to sign in</TextLink>
      </p>
    </SimplePage>
  );
}
