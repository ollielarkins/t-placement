import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { HiddenFields } from "@/components/pipeline/action-button";
import { ButtonLink } from "@/components/ui/button";
import { Card, PageHeader } from "@/components/ui/display";
import { ActionForm, SubmitButton, TextAreaField } from "@/components/ui/form";
import { requireEmployer } from "@/lib/auth/session";
import { placementMoves } from "@/lib/placements/filters";
import { placementLink } from "@/lib/placements/links";
import { getPlacement } from "@/lib/placements/queries";
import { pausePlacement } from "../../actions";

export const metadata: Metadata = { title: "Pause a placement" };

// A pause needs a reason, and the student and their college read it, so it is asked for
// here rather than done from a button on the placement page.
export default async function PausePlacementPage({ params }: PageProps<"/employer/placements/[id]/pause">) {
  const [{ organisation }, { id }] = await Promise.all([requireEmployer(), params]);
  const placement = await getPlacement(organisation.id, id);
  if (!placement) notFound();
  // Only a placement that is in progress can be paused. For anything else, show where it stands.
  if (!placementMoves(placement.status).pause) redirect(placementLink(placement.id));

  return (
    <>
      <PageHeader
        title="Pause this placement?"
        lead={`${placement.student.name}, ${placement.role_title}`}
        back={{ href: placementLink(placement.id), label: "the placement" }}
      />
      <Card className="max-w-2xl">
        <div className="space-y-3 text-base">
          <p>The student cannot log hours while the placement is paused. You can resume it when you are ready.</p>
          <p>The student and their college will be told.</p>
        </div>
        <div className="mt-6">
          <ActionForm action={pausePlacement}>
            <HiddenFields fields={{ placement_id: placement.id }} />
            <TextAreaField
              name="reason"
              label="Reason for the pause"
              hint="The student and their college can read this."
              rows={5}
            />
            <div className="flex flex-wrap gap-3">
              <SubmitButton>Pause the placement</SubmitButton>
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
