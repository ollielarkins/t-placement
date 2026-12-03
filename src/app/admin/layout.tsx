import { SignedInFrame } from "@/components/signed-in-frame";
import { requireAdmin } from "@/lib/auth/session";

// Everything under /admin is for T-Placement's own staff.
export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  await requireAdmin();
  return <SignedInFrame>{children}</SignedInFrame>;
}
