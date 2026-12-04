import type { Metadata } from "next";
import { SimplePage } from "@/components/simple-page";
import { TextLink } from "@/components/ui/display";
import { ActionForm, SubmitButton, TextField } from "@/components/ui/form";
import { requestSignInLink } from "../../actions";

export const metadata: Metadata = { title: "Get a sign-in link" };

export default function SignInLinkPage() {
  return (
    <SimplePage title="Get a sign-in link">
      <p className="mb-6">We will email you a link that signs you in. No password needed.</p>
      <ActionForm action={requestSignInLink}>
        <TextField name="email" type="email" label="Email address" autoComplete="email" />
        <SubmitButton>Email me a link</SubmitButton>
      </ActionForm>
      <p className="mt-8 text-sm">
        <TextLink href="/sign-in">Sign in with a password</TextLink>
      </p>
    </SimplePage>
  );
}
