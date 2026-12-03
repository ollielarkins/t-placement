import type { Metadata } from "next";
import { EmptyState, PageHeader } from "@/components/ui/display";
import { requireEmployer } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Checks and documents" };

export default async function VerificationPage() {
  await requireEmployer();
  return (
    <>
      <PageHeader title="Checks and documents" />
      <EmptyState title="This page is being built" />
    </>
  );
}
