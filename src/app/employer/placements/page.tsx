import type { Metadata } from "next";
import { EmptyState, PageHeader } from "@/components/ui/display";
import { requireEmployer } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Placements" };

export default async function PlacementsPage() {
  await requireEmployer();
  return (
    <>
      <PageHeader title="Placements" />
      <EmptyState title="This page is being built" />
    </>
  );
}
