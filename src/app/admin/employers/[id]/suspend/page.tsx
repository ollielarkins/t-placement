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
import { suspendEmployerAction } from "../actions";

export const metadata: Metadata = { title: "Suspend an employer" };

// Suspending has a page of its own: it needs a reason, and the admin is told what it does
// to the employer's listings before confirming.
export default async function SuspendEmployerPage({ params }: PageProps<"/admin/employers/[id]/suspend">) {
  const [, { id }] = await Promise.all([requireAdmin(), params]);
  if (!isUuid(id)) notFound();
  const organisation = await getEmployer(id);
  if (!organisation) notFound();
  const back = { href: employerHref(organisation.id), label: organisation.name };

  if (!canDecide(organisation.status, "suspend")) {
    return (
      <>
        <PageHeader title="This employer cannot be suspended now" back={back} />
        <Card className="max-w-2xl">
          <p className="text-sm">
            Its status is &ldquo;{VERIFICATION_STATUS_BADGE[organisation.status].label}&rdquo;. Only a verified employer
            can be suspended.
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
        title={`Suspend ${organisation.name}?`}
        lead="The employer is told that it has been suspended, with your reason. It cannot publish listings until you lift the suspension."
        back={back}
      />
      <Card className="max-w-2xl">
        <div className="mb-6">
          <Notice tone="warning" title="Suspending pauses this employer's live listings">
            {listingsWarning(liveListings)}
          </Notice>
        </div>
        <ReasonForm
          action={suspendEmployerAction}
          organisationId={organisation.id}
          seenStatus={organisation.status}
          hint="The employer reads this."
          submitLabel="Suspend employer"
          pendingLabel="Suspending"
          cancelHref={back.href}
        />
      </Card>
    </>
  );
}
