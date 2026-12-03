import type { Metadata } from "next";
import { AppFrame } from "@/components/app-frame";
import { PageHeader } from "@/components/ui/display";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Not open yet" };

// Students, colleges and DfE can have accounts, but their screens are not built yet.
export default async function ComingSoonPage() {
  const user = await requireUser();
  return (
    <AppFrame email={user.email}>
      <PageHeader
        title="This part of T-Placement is not open yet"
        lead="Your account is set up. We will email you when your part of the site is ready."
      />
    </AppFrame>
  );
}
