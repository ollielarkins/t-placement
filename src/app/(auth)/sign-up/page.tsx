import type { Metadata } from "next";
import { SimplePage } from "@/components/simple-page";
import { Notice, TextLink } from "@/components/ui/display";
import { ActionForm, SubmitButton, TextField } from "@/components/ui/form";
import { signUp } from "../actions";

export const metadata: Metadata = { title: "Create an employer account" };

export default function SignUpPage() {
  return (
    <SimplePage title="Create an employer account">
      <p className="mb-6">
        Offer T Level industry placements to students near you. Start with your name and work email address.
        We will email you a link to confirm it.
      </p>
      <ActionForm action={signUp}>
        <TextField name="full_name" label="Full name" autoComplete="name" />
        <TextField
          name="email"
          type="email"
          label="Work email address"
          hint="Use an address at your organisation if you have one."
          autoComplete="email"
        />
        <SubmitButton>Continue</SubmitButton>
      </ActionForm>
      <div className="mt-8 space-y-4 text-sm">
        <p>
          Already have an account? <TextLink href="/sign-in">Sign in</TextLink>
        </p>
        <Notice title="Students and colleges">
          T-Placement is not open to students and colleges yet. Employers can join now.
        </Notice>
      </div>
    </SimplePage>
  );
}
