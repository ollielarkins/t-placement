import type { Metadata } from "next";
import { EmptyState, PageHeader } from "@/components/ui/display";
import { requireEmployer } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Change a listing" };

export default async function EditListingPage() {
  await requireEmployer();
  return (
    <>
      <PageHeader title="Change a listing" />
      <EmptyState title="This page is being built" />
    </>
  );
}
