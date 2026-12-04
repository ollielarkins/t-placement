import type { Metadata } from "next";
import { SimplePage } from "@/components/simple-page";
import { TextLink } from "@/components/ui/display";
import { ActionForm, SubmitButton } from "@/components/ui/form";
import { confirmEmailLink } from "../../actions";

export const metadata: Metadata = { title: "Confirm it is you" };

const BUTTONS: Record<string, string> = {
  signup: "Confirm my email address",
  invite: "Set up my account",
  magiclink: "Sign in",
  email: "Sign in",
  recovery: "Choose a new password",
  email_change: "Confirm my new email address",
};

// Where the links in our emails land. Opening the page does nothing by itself: the link is
// only used when the button is pressed. Some email systems open every link to check it,
// and that would otherwise use the link up before the person gets to it.
export default async function ConfirmPage({ searchParams }: PageProps<"/auth/confirm">) {
  const { token_hash: tokenHash, type } = await searchParams;
  const button = typeof type === "string" ? BUTTONS[type] : undefined;

  if (typeof tokenHash !== "string" || typeof type !== "string" || !button) {
    return (
      <SimplePage title="This link does not work">
        <p>The link is incomplete. Copy the whole link from the email, or ask for a new one.</p>
        <p className="mt-8 text-sm">
          <TextLink href="/sign-in">Go to sign in</TextLink>
        </p>
      </SimplePage>
    );
  }

  return (
    <SimplePage title="Confirm it is you">
      <p className="mb-6">Press the button to carry on.</p>
      <ActionForm action={confirmEmailLink}>
        <input type="hidden" name="token_hash" value={tokenHash} />
        <input type="hidden" name="type" value={type} />
        <SubmitButton>{button}</SubmitButton>
      </ActionForm>
      <p className="mt-8 text-sm">
        Link not working? <TextLink href="/sign-in/link">Get a new sign-in link</TextLink>
      </p>
    </SimplePage>
  );
}
