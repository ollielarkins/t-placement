import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DocumentStatus, DownloadLink } from "@/components/trust/documents";
import { ButtonLink } from "@/components/ui/button";
import { Card, Details, PageHeader } from "@/components/ui/display";
import { ActionForm, SubmitButton, TextField } from "@/components/ui/form";
import { employerHref } from "@/lib/admin/links";
import { getEmployer } from "@/lib/admin/queries";
import { requireAdmin } from "@/lib/auth/session";
import { londonDate } from "@/lib/documents/checklist";
import { isUuid } from "@/lib/documents/files";
import { getDocument } from "@/lib/documents/queries";
import { formatDate, todayInLondon } from "@/lib/format";
import { DOCUMENT_KINDS } from "@/lib/labels";
import { checkDocumentAction } from "../../../actions";

export const metadata: Metadata = { title: "Check a document" };

// Marking a document as checked cannot be undone, and from then on the employer cannot
// delete it. So it is confirmed on a page of its own, where the admin can download the
// file once more and, for insurance, confirm or correct the date it runs out.
export default async function CheckDocumentPage({
  params,
}: PageProps<"/admin/employers/[id]/documents/[documentId]/check">) {
  const [, { id, documentId }] = await Promise.all([requireAdmin(), params]);
  if (!isUuid(id) || !isUuid(documentId)) notFound();
  const [organisation, document] = await Promise.all([getEmployer(id), getDocument(documentId)]);
  if (!organisation || !document || document.organisation_id !== organisation.id) notFound();

  const today = todayInLondon();
  const back = { href: employerHref(organisation.id), label: organisation.name };
  const isInsurance = document.kind === "insurance";

  return (
    <>
      <PageHeader
        title={document.checked_at ? "This document has already been checked" : "Check this document"}
        lead={`${DOCUMENT_KINDS[document.kind]} from ${organisation.name}`}
        back={back}
      />
      <Card className="max-w-2xl">
        <Details
          rows={[
            ["Document", DOCUMENT_KINDS[document.kind]],
            ["File", document.file_name],
            ["Uploaded", formatDate(londonDate(document.created_at))],
            ...(isInsurance
              ? [[document.checked_at ? "Runs out" : "Runs out, as the employer entered it", formatDate(document.expires_on)] as const]
              : []),
            ["Status", <DocumentStatus key="status" document={document} today={today} />],
          ]}
        />
        <p className="mt-4 text-sm">
          <DownloadLink document={document} />
        </p>

        {document.checked_at ? (
          <p className="mt-6">
            <ButtonLink href={back.href} variant="secondary">
              Back to {organisation.name}
            </ButtonLink>
          </p>
        ) : (
          <div className="mt-6">
            <ActionForm action={checkDocumentAction} values={{ expires_on: document.expires_on ?? "" }}>
              <input type="hidden" name="document_id" value={document.id} />
              <p className="text-sm">
                Download the file and read it before you mark it as checked. You cannot undo this, and the employer
                can no longer delete the document afterwards.
              </p>
              {isInsurance ? (
                <TextField
                  name="expires_on"
                  type="date"
                  label="Date the insurance runs out"
                  hint="This is the date the employer entered. Check it against the certificate and correct it if it is wrong."
                  width="max-w-52"
                />
              ) : null}
              <div className="flex flex-wrap gap-3">
                <SubmitButton pendingLabel="Saving">Mark as checked</SubmitButton>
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
