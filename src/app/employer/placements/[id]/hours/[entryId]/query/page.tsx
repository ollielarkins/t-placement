import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { HiddenFields } from "@/components/pipeline/action-button";
import { ButtonLink } from "@/components/ui/button";
import { Card, Details, PageHeader } from "@/components/ui/display";
import { ActionForm, SubmitButton, TextAreaField } from "@/components/ui/form";
import { requireEmployer } from "@/lib/auth/session";
import { formatDate } from "@/lib/format";
import { canQueryHours } from "@/lib/placements/filters";
import { HOURS_FIELD, shownHoursField } from "@/lib/placements/form";
import { getHoursEntry } from "@/lib/placements/hours";
import { placementLink } from "@/lib/placements/links";
import { getPlacement } from "@/lib/placements/queries";
import { hoursCount } from "@/lib/placements/words";
import { queryHours } from "../../actions";

export const metadata: Metadata = { title: "Query a day's hours" };

// Asking the student to check a day's hours needs a note saying what to check, which the
// student reads, so it has a page of its own.
export default async function QueryHoursPage({ params }: PageProps<"/employer/placements/[id]/hours/[entryId]/query">) {
  const [{ organisation }, { id, entryId }] = await Promise.all([requireEmployer(), params]);
  const placement = await getPlacement(organisation.id, id);
  if (!placement) notFound();
  // The day has to be one logged against this placement.
  const entry = await getHoursEntry(placement.id, entryId);
  if (!entry) notFound();
  const back = placementLink(placement.id, { fragment: "hours" });
  // Only hours that are waiting can be queried, and only while the student could still
  // send them again. For anything else, the placement page says where the day stands.
  if (entry.status !== "submitted" || !canQueryHours(placement.status)) redirect(back);

  return (
    <>
      <PageHeader
        title="Query these hours?"
        lead={`${placement.student.name}, ${placement.role_title}`}
        back={{ href: back, label: "the placement" }}
      />
      <Card className="max-w-2xl">
        <Details
          rows={[
            ["Date", formatDate(entry.work_date)],
            ["Hours", hoursCount(entry.hours)],
            [
              "Student's note",
              entry.note ? <span className="whitespace-pre-wrap break-words">{entry.note}</span> : <span className="text-muted">No note</span>,
            ],
          ]}
        />
        <div className="mt-4 space-y-3 text-base">
          <p>The student will be asked to check this day and send the hours again.</p>
        </div>
        <div className="mt-6">
          <ActionForm action={queryHours}>
            <HiddenFields fields={{ placement_id: placement.id, [HOURS_FIELD]: shownHoursField(entry) }} />
            <TextAreaField
              name="note"
              label="What needs checking?"
              hint="The student will read this, so write it for them."
              rows={4}
            />
            <div className="flex flex-wrap gap-3">
              <SubmitButton>Query these hours</SubmitButton>
              <ButtonLink href={back} variant="secondary">
                Cancel
              </ButtonLink>
            </div>
          </ActionForm>
        </div>
      </Card>
    </>
  );
}
