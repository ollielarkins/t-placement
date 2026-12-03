import type { Metadata } from "next";
import { EmptyState, PageHeader } from "@/components/ui/display";
import { requireEmployer } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Application" };

export default async function ApplicationPage() {
  await requireEmployer();
  return (
    <>
      <PageHeader title="Application" />
      <EmptyState title="This page is being built" />
    </>
  );
}
