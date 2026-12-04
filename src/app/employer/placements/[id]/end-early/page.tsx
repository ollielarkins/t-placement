import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { HiddenFields } from "@/components/pipeline/action-button";
import { ButtonLink } from "@/components/ui/button";
import { Card, PageHeader } from "@/components/ui/display";
import { ActionForm, SubmitButton, TextAreaField } from "@/components/ui/form";
import { requireEmployer } from "@/lib/auth/session";
import { placementMoves } from "@/lib/placements/filters";
import { getHoursTotals } from "@/lib/placements/hours";
import { placementLink } from "@/lib/placements/links";
import { getPlacement } from "@/lib/placements/queries";
import { hoursOverDays, NO_HOURS } from "@/lib/placements/words";
import { endPlacementEarly } from "../../actions";

export const metadata: Metadata = { title: "End a placement early" };

// Ending a placement cannot be undone and needs a reason the student and their college
// read, so it has a page of its own. A placement the college has approved but that will
// never start is ended the same way.
export default async function EndPlacementPage({ params }: PageProps<"/employer/placements/[id]/end-early">) {
  const [{ organisation }, { id }] = await Promise.all([requireEmployer(), params]);
  const placement = await getPlacement(organisation.id, id);
  if (!placement) notFound();
  if (!placementMoves(placement.status).endEarly) redirect(placementLink(placement.id));

  const notStarted = placement.status === "approved";
  const hours = notStarted ? NO_HOURS : ((await getHoursTotals([placement.id])).get(placement.id) ?? NO_HOURS);

  return (
    <>
      <PageHeader
        title={notStarted ? "Say this placement will not go ahead?" : "End this placement early?"}
        lead={`${placement.student.name}, ${placement.role_title}`}
        back={{ href: placementLink(placement.id), label: "the placement" }}
      />
      <Card className="max-w-2xl">
        <div className="space-y-3 text-base">
          <p className="font-semibold text-navy">
            {notStarted
              ? "This cannot be undone. The placement will be marked as ended early and cannot be started."
              : "This cannot be undone. A placement that has ended early cannot be restarted."}
          </p>
          <p>The student and their college will be told.</p>
          {notStarted ? null : <p>The student will not be able to log any more hours.</p>}
          {hours.waitingDays > 0 ? (
            <p>
              {hoursOverDays(hours.waiting, hours.waitingDays)} {hours.waitingDays === 1 ? "is" : "are"} waiting for you
              to confirm. You can still confirm them afterwards.
            </p>
          ) : null}
          {placement.status === "in_progress" ? (
            <p>If the placement only needs to stop for a while, go back and pause it instead.</p>
          ) : null}
        </div>
        <div className="mt-6">
          <ActionForm action={endPlacementEarly}>
            <HiddenFields fields={{ placement_id: placement.id }} />
            <TextAreaField
              name="reason"
              label={notStarted ? "Reason it will not go ahead" : "Reason for ending early"}
              hint="The student and their college can read this."
              rows={5}
            />
            <div className="flex flex-wrap gap-3">
              <SubmitButton variant="danger">
                {notStarted ? "Confirm it will not go ahead" : "End the placement early"}
              </SubmitButton>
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
