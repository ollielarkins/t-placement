import type { Metadata } from "next";
import { FlashNotice } from "@/components/flash";
import { Badge, Card, CardTitle, PageHeader, TextLink, type BadgeTone } from "@/components/ui/display";
import { requireEmployer, type VerificationStatus } from "@/lib/auth/session";
import { VERIFICATION_STATUS } from "@/lib/format";

export const metadata: Metadata = { title: "Dashboard" };

const STATUS_TONES: Record<VerificationStatus, BadgeTone> = {
  pending: "warning",
  verified: "success",
  rejected: "error",
  suspended: "error",
};

export default async function EmployerDashboard({ searchParams }: PageProps<"/employer">) {
  const [{ organisation, profile }, { notice }] = await Promise.all([requireEmployer(), searchParams]);
  const firstName = (profile.preferred_name || profile.full_name || "").split(" ")[0];

  return (
    <>
      <FlashNotice notice={notice} />
      <PageHeader title={firstName ? `Hello, ${firstName}` : "Dashboard"} lead={organisation.name} />
      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardTitle>Your organisation</CardTitle>
          <p className="mt-3">
            <Badge tone={STATUS_TONES[organisation.status]}>{VERIFICATION_STATUS[organisation.status]}</Badge>
          </p>
          <p className="mt-4 text-sm">
            <TextLink href="/employer/organisation">See your organisation&apos;s details</TextLink>
          </p>
        </Card>
      </div>
    </>
  );
}
