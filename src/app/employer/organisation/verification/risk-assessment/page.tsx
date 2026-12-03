import type { Metadata } from "next";
import { forbidden } from "next/navigation";
import { DocumentUploadForm } from "@/components/trust/document-upload-form";
import { PageHeader } from "@/components/ui/display";
import { requireEmployer } from "@/lib/auth/session";
import { uploadRiskAssessment } from "../actions";

export const metadata: Metadata = { title: "Upload your risk assessment" };

export default async function UploadRiskAssessmentPage({
  searchParams,
}: PageProps<"/employer/organisation/verification/risk-assessment">) {
  const [{ isOrganisationAdmin }, { problem }] = await Promise.all([requireEmployer(), searchParams]);
  if (!isOrganisationAdmin) forbidden();

  return (
    <>
      <PageHeader
        title="Upload your risk assessment"
        lead="We check it before we verify your organisation."
        back={{ href: "/employer/organisation/verification", label: "checks and documents" }}
      />
      <DocumentUploadForm
        action={uploadRiskAssessment}
        fileLabel="Risk assessment"
        submitLabel="Upload risk assessment"
        problem={problem}
      />
    </>
  );
}
