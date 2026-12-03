import type { Metadata } from "next";
import { EmptyState, PageHeader } from "@/components/ui/display";
import { requireEmployer } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Create a listing" };

export default async function NewListingPage() {
  await requireEmployer();
  return (
    <>
      <PageHeader title="Create a listing" />
      <EmptyState title="This page is being built" />
    </>
  );
}
