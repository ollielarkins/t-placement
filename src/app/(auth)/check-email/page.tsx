import type { Metadata } from "next";
import { SimplePage } from "@/components/simple-page";
import { TextLink } from "@/components/ui/display";

export const metadata: Metadata = { title: "Check your email" };

// What we say after emailing a link. The words never confirm whether an address has an
// account: "if" is deliberate.
const MESSAGES: Record<string, string> = {
  "sign-up": "We have sent you an email with a link to confirm your address. Use it to finish creating your account.",
  "sign-in": "If that address has an account, we have sent it an email with a link to sign in.",
  reset: "If that address has an account, we have sent it an email with a link to choose a new password.",
  "email-change": "One more step: use the link in the email we sent to your other address too. Your email address changes once both links have been used.",
};

export default async function CheckEmailPage({ searchParams }: PageProps<"/check-email">) {
  const { kind } = await searchParams;
  const message = (typeof kind === "string" ? MESSAGES[kind] : undefined) ?? MESSAGES["sign-in"];
  return (
    <SimplePage title="Check your email">
      <p>{message}</p>
      <p className="mt-4">The link works once and lasts for 1 hour. If nothing arrives in a few minutes, look in your junk folder.</p>
      <p className="mt-8 text-sm">
        <TextLink href="/sign-in">Back to sign in</TextLink>
      </p>
    </SimplePage>
  );
}
