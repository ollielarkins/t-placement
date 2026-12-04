import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ReasonForm } from "@/components/trust/reason-form";
import { ButtonLink } from "@/components/ui/button";
import { Card, Notice, PageHeader } from "@/components/ui/display";
import { canDecide, listingsWarning } from "@/lib/admin/decisions";
import { employerHref } from "@/lib/admin/links";
import { countLiveListings, getEmployer } from "@/lib/admin/queries";
import { requireAdmin } from "@/lib/auth/session";
import { isUuid } from "@/lib/documents/files";
import { VERIFICATION_STATUS_BADGE } from "@/lib/labels";
import { rejectEmployerAction } from "../actions";

export const metadata: Metadata = { title: "Reject an employer" };

// Rejecting has a page of its own: it needs a reason, and the admin is told what it does
// to the employer's listings before confirming.
export default async function RejectEmployerPage({ params }: PageProps<"/admin/employers/[id]/reject">) {
  const [, { id }] = await Promise.all([requireAdmin(), params]);
  if (!isUuid(id)) notFound();
  const organisation = await getEmployer(id);
  if (!organisation) notFound();
  const back = { href: employerHref(organisation.id), label: organisation.name };

  if (!canDecide(organisation.status, "reject")) {
    return (
      <>
        <PageHeader title="This employer cannot be rejected now" back={back} />
        <Card className="max-w-2xl">
          <p className="text-sm">
            Its status is &ldquo;{VERIFICATION_STATUS_BADGE[organisation.status].label}&rdquo;. Only an employer that is
            waiting to be verified can be rejected.
          </p>
          <p className="mt-6">
            <ButtonLink href={back.href} variant="secondary">
              Back to {organisation.name}
            </ButtonLink>
          </p>
        </Card>
      </>
    );
  }

  const liveListings = await countLiveListings(organisation.id);

  return (
    <>
      <PageHeader
        title={`Reject ${organisation.name}?`}
        lead="The employer is told that we could not verify it, with your reason. It can put things right and ask to be checked again."
        back={back}
      />
      <Card className="max-w-2xl">
        <div className="mb-6">
          <Notice tone="warning" title="Rejecting pauses this employer's live listings">
            {listingsWarning(liveListings)}
          </Notice>
        </div>
        <ReasonForm
          action={rejectEmployerAction}
          organisationId={organisation.id}
          seenStatus={organisation.status}
          hint="The employer reads this. Say what they need to change so that we can verify them."
          submitLabel="Reject employer"
          pendingLabel="Rejecting"
          cancelHref={back.href}
        />
      </Card>
    </>
  );
}
