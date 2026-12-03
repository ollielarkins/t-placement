import type { Metadata } from "next";
import { EmptyState, PageHeader } from "@/components/ui/display";
import { requireEmployer } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Report a concern" };

export default async function ReportConcernPage() {
  await requireEmployer();
  return (
    <>
      <PageHeader title="Report a concern" />
      <EmptyState title="This page is being built" />
    </>
  );
}
