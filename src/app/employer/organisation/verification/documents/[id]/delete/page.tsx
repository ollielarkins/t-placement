import type { Metadata } from "next";
import { forbidden, notFound } from "next/navigation";
import { DocumentStatus, DownloadLink } from "@/components/trust/documents";
import { ButtonLink } from "@/components/ui/button";
import { Card, Details, Notice, PageHeader } from "@/components/ui/display";
import { ActionForm, SubmitButton } from "@/components/ui/form";
import { requireEmployer } from "@/lib/auth/session";
import { londonDate } from "@/lib/documents/checklist";
import { isUuid } from "@/lib/documents/files";
import { getDocument } from "@/lib/documents/queries";
import { formatDate, todayInLondon } from "@/lib/format";
import { DOCUMENT_KINDS } from "@/lib/labels";
import { deleteDocumentAction } from "../../../actions";

export const metadata: Metadata = { title: "Delete a document" };

// Deleting cannot be undone, so it gets a page of its own to confirm on. An id that does
// not exist and a document that belongs to another organisation both give "page not found".
export default async function DeleteDocumentPage({
  params,
}: PageProps<"/employer/organisation/verification/documents/[id]/delete">) {
  const [{ organisation, isOrganisationAdmin }, { id }] = await Promise.all([requireEmployer(), params]);
  if (!isUuid(id)) notFound();
  const document = await getDocument(id);
  if (!document || document.organisation_id !== organisation.id) notFound();
  if (!isOrganisationAdmin) forbidden();

  const today = todayInLondon();
  const back = { href: "/employer/organisation/verification", label: "checks and documents" } as const;

  return (
    <>
      <PageHeader title={document.checked_at ? "This document cannot be deleted" : "Delete this document?"} back={back} />
      <Card className="max-w-2xl">
        <Details
          rows={[
            ["Document", DOCUMENT_KINDS[document.kind]],
            ["File", document.file_name],
            ["Uploaded", formatDate(londonDate(document.created_at))],
            ...(document.expires_on ? [["Runs out", formatDate(document.expires_on)] as const] : []),
            ["Status", <DocumentStatus key="status" document={document} today={today} />],
          ]}
        />
        <p className="mt-4 text-sm">
          <DownloadLink document={document} />
        </p>
        {document.checked_at ? (
          <div className="mt-6 space-y-6">
            <Notice title="We have checked this document, so it stays on your record" />
            <ButtonLink href={back.href} variant="secondary">
              Back to checks and documents
            </ButtonLink>
          </div>
        ) : (
          <div className="mt-6">
            <ActionForm action={deleteDocumentAction}>
              <p className="text-sm">The file will be deleted for good. You cannot undo this.</p>
              <input type="hidden" name="document_id" value={document.id} />
              <div className="flex flex-wrap gap-3">
                <SubmitButton variant="danger" pendingLabel="Deleting">
                  Delete document
                </SubmitButton>
                <ButtonLink href={back.href} variant="secondary">
                  Cancel
                </ButtonLink>
              </div>
            </ActionForm>
          </div>
        )}
      </Card>
    </>
  );
}
