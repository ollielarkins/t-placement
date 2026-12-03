import type { Metadata } from "next";
import { EmptyState, PageHeader } from "@/components/ui/display";
import { requireEmployer } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Team" };

export default async function TeamPage() {
  await requireEmployer();
  return (
    <>
      <PageHeader title="Team" />
      <EmptyState title="This page is being built" />
    </>
  );
}
