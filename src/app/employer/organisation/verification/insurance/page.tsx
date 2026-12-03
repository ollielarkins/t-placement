import type { Metadata } from "next";
import { forbidden } from "next/navigation";
import { DocumentUploadForm } from "@/components/trust/document-upload-form";
import { PageHeader } from "@/components/ui/display";
import { TextField } from "@/components/ui/form";
import { requireEmployer } from "@/lib/auth/session";
import { uploadInsurance } from "../actions";

export const metadata: Metadata = { title: "Upload your insurance certificate" };

export default async function UploadInsurancePage({
  searchParams,
}: PageProps<"/employer/organisation/verification/insurance">) {
  const [{ isOrganisationAdmin }, { problem }] = await Promise.all([requireEmployer(), searchParams]);
  if (!isOrganisationAdmin) forbidden();

  return (
    <>
      <PageHeader
        title="Upload your insurance certificate"
        lead="Your employer's liability insurance certificate. We check it before we verify your organisation."
        back={{ href: "/employer/organisation/verification", label: "checks and documents" }}
      />
      <DocumentUploadForm action={uploadInsurance} fileLabel="Certificate" submitLabel="Upload certificate" problem={problem}>
        <TextField
          name="expires_on"
          type="date"
          label="Date the insurance runs out"
          hint="This is on the certificate."
          width="max-w-52"
        />
      </DocumentUploadForm>
    </>
  );
}
