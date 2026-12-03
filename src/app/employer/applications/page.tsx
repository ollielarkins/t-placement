import type { Metadata } from "next";
import { EmptyState, PageHeader } from "@/components/ui/display";
import { requireEmployer } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Applications" };

export default async function ApplicationsPage() {
  await requireEmployer();
  return (
    <>
      <PageHeader title="Applications" />
      <EmptyState title="This page is being built" />
    </>
  );
}
