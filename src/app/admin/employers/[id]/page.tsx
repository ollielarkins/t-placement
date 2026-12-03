import type { Metadata } from "next";
import { EmptyState, PageHeader } from "@/components/ui/display";
import { requireAdmin } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Employer" };

export default async function AdminEmployerPage() {
  await requireAdmin();
  return (
    <>
      <PageHeader title="Employer" />
      <EmptyState title="This page is being built" />
    </>
  );
}
