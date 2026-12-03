import type { Metadata } from "next";
import { EmptyState, PageHeader } from "@/components/ui/display";
import { requireEmployer } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Listing" };

export default async function ListingPage() {
  await requireEmployer();
  return (
    <>
      <PageHeader title="Listing" />
      <EmptyState title="This page is being built" />
    </>
  );
}
