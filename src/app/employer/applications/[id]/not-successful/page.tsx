import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { HiddenFields } from "@/components/pipeline/action-button";
import { ButtonLink } from "@/components/ui/button";
import { Card, PageHeader } from "@/components/ui/display";
import { ActionForm, SubmitButton, TextAreaField } from "@/components/ui/form";
import { applicationLink } from "@/lib/applications/links";
import { getApplication } from "@/lib/applications/queries";
import { requireEmployer } from "@/lib/auth/session";
import { markNotSuccessful } from "../../actions";

export const metadata: Metadata = { title: "Mark an application as not successful" };

// Saying no is final and the student reads the reason, so it has a page of its own. An
// offer that has not been accepted yet is withdrawn the same way.
export default async function NotSuccessfulPage({ params }: PageProps<"/employer/applications/[id]/not-successful">) {
  const [{ organisation }, { id }] = await Promise.all([requireEmployer(), params]);
  const application = await getApplication(organisation.id, id);
  if (!application) notFound();
  const withdrawing = application.status === "offered";
  const undecided = application.status === "applied" || application.status === "shortlisted";
  if (!withdrawing && !undecided) redirect(applicationLink(application.id));

  return (
    <>
      <PageHeader
        title={withdrawing ? "Withdraw this offer?" : "Mark this application as not successful?"}
        lead={`${application.student.name}, ${application.listing.title}`}
        back={{ href: applicationLink(application.id), label: "the application" }}
      />
      <Card className="max-w-2xl">
        <div className="space-y-3 text-base">
          <p className="font-semibold text-navy">This cannot be undone.</p>
          <p>
            {withdrawing
              ? "The student will be told that the offer has been withdrawn, and will no longer be able to accept it."
              : "The student will be told that their application was not successful."}
          </p>
        </div>
        <div className="mt-6">
          <ActionForm action={markNotSuccessful}>
            <HiddenFields fields={{ application_id: application.id }} />
            <TextAreaField
              name="reason"
              label="Reason"
              hint="The student will see this reason, so write it for them."
              rows={5}
            />
            <div className="flex flex-wrap gap-3">
              <SubmitButton variant="danger">{withdrawing ? "Withdraw the offer" : "Mark as not successful"}</SubmitButton>
              <ButtonLink href={applicationLink(application.id)} variant="secondary">
                Cancel
              </ButtonLink>
            </div>
          </ActionForm>
        </div>
      </Card>
    </>
  );
}
