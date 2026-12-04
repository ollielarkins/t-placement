import type { ReactNode } from "react";
import { SignedInFrame } from "@/components/signed-in-frame";
import { TextLink } from "@/components/ui/display";
import { requireEmployer, type VerificationStatus } from "@/lib/auth/session";
import { hasInsuranceInDate } from "@/lib/documents/queries";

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

// A verified employer whose insurance has run out, or has not been checked, can do less until
// we have checked a new certificate. The database refuses the rest; this says why first.
const NO_INSURANCE = (
  <>
    <strong>We do not have a checked insurance certificate for your organisation that is in date.</strong> Until we
    have checked a new one, you cannot make offers, start placements, confirm hours or publish listings.{" "}
    <TextLink href="/employer/organisation/verification">See your checks and documents</TextLink>
  </>
);

// Everything under /employer is for members of an employer organisation.
export default async function EmployerLayout({ children }: LayoutProps<"/employer">) {
  const { organisation } = await requireEmployer();
  const banner =
    organisation.status !== "verified"
      ? STATUS_BANNERS[organisation.status]
      : (await hasInsuranceInDate(organisation.id))
        ? null
        : NO_INSURANCE;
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
