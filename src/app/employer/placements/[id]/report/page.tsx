import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { HiddenFields } from "@/components/pipeline/action-button";
import { Emergency } from "@/components/pipeline/concern-card";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardTitle, Details, Notice, PageHeader } from "@/components/ui/display";
import { ActionForm, RadioField, SubmitButton, TextAreaField } from "@/components/ui/form";
import { requireEmployer } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/format";
import { REPORT_CATEGORIES } from "@/lib/labels";
import { concernChoices } from "@/lib/placements/form";
import { placementLink, reportConcernLink } from "@/lib/placements/links";
import { getPlacement, type Placement } from "@/lib/placements/queries";
import { getOwnReport, type OwnReport } from "@/lib/placements/reports";
import { whoCanReadReport, whoIsToldOfReport } from "@/lib/placements/words";
import { reportConcern } from "./actions";

export const metadata: Metadata = { title: "Report a concern" };

// Reporting a concern about a placement, and the confirmation afterwards. Any member of
// the organisation can report about any of its placements, whatever the placement's status.
export default async function ReportConcernPage({ params, searchParams }: PageProps<"/employer/placements/[id]/report">) {
  const [{ user, organisation }, { id }, query] = await Promise.all([requireEmployer(), params, searchParams]);
  const placement = await getPlacement(organisation.id, id);
  if (!placement) notFound();
  // After a report is sent the address names it (?sent=<id>). The confirmation is only
  // shown if that report is in the database, about this placement, and this person's own.
  const sent = await getOwnReport(placement.id, user.id, query.sent);
  return sent ? <ReportSent placement={placement} report={sent} /> : <ReportForm placement={placement} />;
}

const about = (placement: Placement) => `About ${placement.student.name}'s placement: ${placement.role_title}`;

function ReportForm({ placement }: { placement: Placement }) {
  return (
    <>
      <PageHeader
        title="Report a concern"
        lead={about(placement)}
        back={{ href: placementLink(placement.id), label: "the placement" }}
      />
      <div className="max-w-2xl space-y-6">
        <Emergency />
        <Card>
          <CardTitle>Who will be told</CardTitle>
          <div className="mt-3 space-y-2 text-base">
            <p>{whoIsToldOfReport(placement.student.college)}</p>
            <p>Nobody else in your organisation can see your report, and nor can the student.</p>
          </div>
        </Card>
        <Card>
          <ActionForm action={reportConcern}>
            <HiddenFields fields={{ placement_id: placement.id }} />
            <RadioField name="category" label="What kind of concern is it?" options={concernChoices} />
            <TextAreaField
              name="body"
              label="What happened?"
              hint="Say what you saw or were told, and when, in your own words."
              rows={8}
            />
            <div className="flex flex-wrap gap-3">
              <SubmitButton pendingLabel="Sending">Send report</SubmitButton>
              <ButtonLink href={placementLink(placement.id)} variant="secondary">
                Cancel
              </ButtonLink>
            </div>
          </ActionForm>
        </Card>
      </div>
    </>
  );
}

function ReportSent({ placement, report }: { placement: Placement; report: OwnReport }) {
  return (
    <>
      <PageHeader title="Your report has been sent" lead={about(placement)} />
      <div className="max-w-2xl space-y-6">
        <Notice tone="success" title="Your report has been sent to T-Placement.">
          <p>{whoCanReadReport(placement.student.college)}</p>
        </Notice>
        <Card>
          <CardTitle>What you sent</CardTitle>
          <div className="mt-2">
            <Details
              rows={[
                ["Sent", formatDateTime(report.created_at)],
                ["Kind of concern", REPORT_CATEGORIES[report.category]],
                ["What happened", <span key="body" className="whitespace-pre-wrap break-words">{report.body}</span>],
              ]}
            />
          </div>
        </Card>
        <Emergency />
        <p className="flex flex-wrap gap-3">
          <ButtonLink href={placementLink(placement.id)}>Back to the placement</ButtonLink>
          <ButtonLink href={reportConcernLink(placement.id)} variant="secondary">
            Report something else
          </ButtonLink>
        </p>
      </div>
    </>
  );
}
