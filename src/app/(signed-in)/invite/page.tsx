import type { Metadata } from "next";
import { EmptyState, PageHeader } from "@/components/ui/display";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Join an organisation" };

export default async function InvitePage() {
  await requireUser();
  return (
    <>
      <PageHeader title="Join an organisation" />
      <EmptyState title="This page is being built" />
    </>
  );
}
