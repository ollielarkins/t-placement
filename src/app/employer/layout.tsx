import type { ReactNode } from "react";
import { SignedInFrame } from "@/components/signed-in-frame";
import { TextLink } from "@/components/ui/display";
import { requireEmployer, type VerificationStatus } from "@/lib/auth/session";

const STATUS_BANNERS: Record<Exclude<VerificationStatus, "verified">, ReactNode> = {
  pending: (
    <>
      <strong>Your organisation is waiting to be verified.</strong> You can get listings ready, but students will not
      see them until we have checked your details.{" "}
      <TextLink href="/employer/organisation/verification">See what we need</TextLink>
    </>
  ),
  rejected: (
    <>
      <strong>We could not verify your organisation.</strong>{" "}
      <TextLink href="/employer/organisation/verification">See what to change</TextLink>
    </>
  ),
  suspended: <strong>Your organisation is suspended and your listings are hidden from students.</strong>,
};

// Everything under /employer is for members of an employer organisation.
export default async function EmployerLayout({ children }: LayoutProps<"/employer">) {
  const { organisation } = await requireEmployer();
  const banner = organisation.status === "verified" ? null : STATUS_BANNERS[organisation.status];
  return (
    <SignedInFrame
      banner={
        banner ? (
          <p className="mx-auto max-w-5xl px-4 py-3 text-sm text-navy sm:px-6">
            {banner}
            {organisation.status_note ? <span className="block">Reason: {organisation.status_note}</span> : null}
          </p>
        ) : null
      }
    >
      {children}
    </SignedInFrame>
  );
}
