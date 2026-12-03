import type { Metadata } from "next";
import { EmptyState, PageHeader } from "@/components/ui/display";
import { requireEmployer } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Messages" };

export default async function MessagesPage() {
  await requireEmployer();
  return (
    <>
      <PageHeader title="Messages" />
      <EmptyState title="This page is being built" />
    </>
  );
}
