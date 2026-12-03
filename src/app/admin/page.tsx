import type { Metadata } from "next";
import { AppFrame } from "@/components/app-frame";
import { PageHeader } from "@/components/ui/display";
import { requireAdmin } from "@/lib/auth/session";

export const metadata: Metadata = { title: "T-Placement admin" };

export default async function AdminHome() {
  const { user } = await requireAdmin();
  return (
    <AppFrame email={user.email}>
      <PageHeader title="T-Placement admin" lead="Checks on employers before students can see their placements." />
    </AppFrame>
  );
}
