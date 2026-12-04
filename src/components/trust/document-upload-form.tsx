import type { ReactNode } from "react";
import { FileSizeGuard } from "@/components/trust/file-size-guard";
import { ButtonLink } from "@/components/ui/button";
import { Card, Notice } from "@/components/ui/display";
import { ActionForm, FileField, SubmitButton, type FormAction } from "@/components/ui/form";
import { DOCUMENT_ACCEPT, MAX_DOCUMENT_BYTES } from "@/lib/documents/files";
import { UPLOAD_MESSAGES } from "@/lib/documents/storage";

// The same words whichever of the three checks below catches the file.
const TOO_BIG = UPLOAD_MESSAGES.too_large;

type DocumentUploadFormProps = {
  action: FormAction;
  fileLabel: string;
  submitLabel: string;
  // The value of ?problem= in the address. The proxy sends someone back here with
  // "too-big" when what they sent was too big for the server to read at all.
  problem: string | string[] | undefined;
  // Questions that go with the file, for example the date insurance runs out.
  children?: ReactNode;
};

// The form for uploading one document, shared by the insurance and risk assessment pages.
// A file that is too big is caught three times over: in the browser when it is chosen (if
// JavaScript is on), by the proxy if the whole post is too big to read, and by the upload
// itself. All three say the same thing.
export function DocumentUploadForm({ action, fileLabel, submitLabel, problem, children }: DocumentUploadFormProps) {
  return (
    <Card className="max-w-2xl">
      {problem === "too-big" ? (
        <div className="mb-6">
          <Notice tone="error" title={TOO_BIG}>
            Nothing was uploaded. Choose a smaller file and try again.
          </Notice>
        </div>
      ) : null}
      <ActionForm action={action}>
        <FileField name="file" label={fileLabel} hint="A PDF, JPG or PNG, up to 10 MB." accept={DOCUMENT_ACCEPT} />
        <FileSizeGuard maxBytes={MAX_DOCUMENT_BYTES} message={TOO_BIG} />
        {children}
        <div className="flex flex-wrap gap-3">
          <SubmitButton pendingLabel="Uploading">{submitLabel}</SubmitButton>
          <ButtonLink href="/employer/organisation/verification" variant="secondary">
            Cancel
          </ButtonLink>
        </div>
      </ActionForm>
    </Card>
  );
}
