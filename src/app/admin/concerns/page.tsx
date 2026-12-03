import type { Metadata } from "next";
import { EmptyState, PageHeader } from "@/components/ui/display";
import { requireAdmin } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Concerns" };

export default async function AdminConcernsPage() {
  await requireAdmin();
  return (
    <>
      <PageHeader title="Concerns" />
      <EmptyState title="This page is being built" />
    </>
  );
}
