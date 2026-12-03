import type { Metadata } from "next";
import { EmptyState, PageHeader } from "@/components/ui/display";
import { requireAdmin } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Employer checks" };

export default async function AdminHome() {
  await requireAdmin();
  return (
    <>
      <PageHeader title="Employer checks" lead="Checks on employers before students can see their listings." />
      <EmptyState title="This page is being built" />
    </>
  );
}
