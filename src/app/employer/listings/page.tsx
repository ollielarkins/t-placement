import type { Metadata } from "next";
import { EmptyState, PageHeader } from "@/components/ui/display";
import { requireEmployer } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Listings" };

export default async function ListingsPage() {
  await requireEmployer();
  return (
    <>
      <PageHeader title="Listings" />
      <EmptyState title="This page is being built" />
    </>
  );
}
