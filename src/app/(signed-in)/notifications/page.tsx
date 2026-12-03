import type { Metadata } from "next";
import { EmptyState, PageHeader } from "@/components/ui/display";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Notifications" };

export default async function NotificationsPage() {
  await requireUser();
  return (
    <>
      <PageHeader title="Notifications" />
      <EmptyState title="This page is being built" />
    </>
  );
}
