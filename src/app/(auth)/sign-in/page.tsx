import type { Metadata } from "next";
import { FlashNotice } from "@/components/flash";
import { SimplePage } from "@/components/simple-page";
import { TextLink } from "@/components/ui/display";
import { ActionForm, SubmitButton, TextField } from "@/components/ui/form";
import { safeNextPath } from "@/lib/safe-next";
import { signIn } from "../actions";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  const { next, notice } = await searchParams;
  const nextPath = safeNextPath(next) ?? "";
  return (
    <SimplePage title="Sign in">
      <FlashNotice notice={notice} />
      <ActionForm action={signIn}>
        <input type="hidden" name="next" value={nextPath} />
        <TextField name="email" type="email" label="Email address" autoComplete="email" />
        <TextField name="password" type="password" label="Password" autoComplete="current-password" />
        <SubmitButton>Sign in</SubmitButton>
      </ActionForm>
      <ul className="mt-8 space-y-3 text-sm">
        <li>
          <TextLink href="/sign-in/link">Email me a sign-in link instead</TextLink>
        </li>
        <li>
          <TextLink href="/forgot-password">I have forgotten my password</TextLink>
        </li>
        <li>
          New to T-Placement? <TextLink href="/sign-up">Create an employer account</TextLink>
        </li>
      </ul>
    </SimplePage>
  );
}
