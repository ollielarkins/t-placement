import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { HiddenFields } from "@/components/pipeline/action-button";
import { ButtonLink } from "@/components/ui/button";
import { Card, PageHeader } from "@/components/ui/display";
import { ActionForm, SubmitButton } from "@/components/ui/form";
import { requireEmployer } from "@/lib/auth/session";
import { placementMoves } from "@/lib/placements/filters";
import { getHoursTotals } from "@/lib/placements/hours";
import { placementLink } from "@/lib/placements/links";
import { getPlacement } from "@/lib/placements/queries";
import { completeBlocker, hoursOverDays, hoursProgress, NO_HOURS } from "@/lib/placements/words";
import { completePlacement } from "../../actions";

export const metadata: Metadata = { title: "Mark a placement as complete" };

// Marking a placement as complete cannot be undone, so it is confirmed here rather than
// done from a button on the placement page.
export default async function CompletePlacementPage({ params }: PageProps<"/employer/placements/[id]/complete">) {
  const [{ organisation }, { id }] = await Promise.all([requireEmployer(), params]);
  const placement = await getPlacement(organisation.id, id);
  if (!placement) notFound();
  if (!placementMoves(placement.status).complete) redirect(placementLink(placement.id));
  const hours = (await getHoursTotals([placement.id])).get(placement.id) ?? NO_HOURS;
  // Not possible until the confirmed hours reach the target: the placement page says how
  // many are still needed.
  if (completeBlocker(placement.hours_target, hours.confirmed)) redirect(placementLink(placement.id));
  const unanswered = hours.waitingDays + hours.queriedDays;

  return (
    <>
      <PageHeader
        title="Mark this placement as complete?"
        lead={`${placement.student.name}, ${placement.role_title}`}
        back={{ href: placementLink(placement.id), label: "the placement" }}
      />
      <Card className="max-w-2xl">
        <div className="space-y-3 text-base">
          <p>{hoursProgress(hours.confirmed, placement.hours_target)}.</p>
          <p className="font-semibold text-navy">This cannot be undone. A complete placement cannot be reopened.</p>
          <p>The student and their college will be told. The student will not be able to log any more hours.</p>
          {hours.waitingDays > 0 ? (
            <p>
              {hoursOverDays(hours.waiting, hours.waitingDays)} {hours.waitingDays === 1 ? "is" : "are"} still waiting
              for you to confirm. You can confirm them afterwards.
            </p>
          ) : null}
          {hours.queriedDays > 0 ? (
            <p>
              {hoursOverDays(hours.queried, hours.queriedDays)} {hours.queriedDays === 1 ? "is" : "are"} queried with
              the student. Once the placement is complete the student cannot send them again, but you can still
              confirm them.
            </p>
          ) : null}
          {unanswered === 0 ? <p>There are no hours waiting to be confirmed.</p> : null}
        </div>
        <div className="mt-6">
          <ActionForm action={completePlacement}>
            <HiddenFields fields={{ placement_id: placement.id }} />
            <div className="flex flex-wrap gap-3">
              <SubmitButton>Mark as complete</SubmitButton>
              <ButtonLink href={placementLink(placement.id)} variant="secondary">
                Cancel
              </ButtonLink>
            </div>
          </ActionForm>
        </div>
      </Card>
    </>
  );
}
