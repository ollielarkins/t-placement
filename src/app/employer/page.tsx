import type { Metadata } from "next";
import { FlashNotice } from "@/components/flash";
import { CountTile } from "@/components/pipeline/count-tile";
import { FirstSteps } from "@/components/pipeline/first-steps";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardTitle, PageHeader, StatusBadge, TextLink } from "@/components/ui/display";
import { requireEmployer } from "@/lib/auth/session";
import { getDashboard } from "@/lib/dashboard/counts";
import {
  countHint,
  countLabel,
  countLink,
  firstSteps,
  notVerified,
  WAITING_FOR_YOU,
  waitingForYou,
  WHERE_THINGS_STAND,
  type CountKey,
} from "@/lib/dashboard/words";
import { VERIFICATION_STATUS_BADGE } from "@/lib/labels";

export const metadata: Metadata = { title: "Dashboard" };

// What needs the employer now: anything standing between the organisation and its first
// placement, then what is waiting for an answer, then where the rest stands.
export default async function EmployerDashboard({ searchParams }: PageProps<"/employer">) {
  const [{ organisation, profile, isOrganisationAdmin }, { notice }] = await Promise.all([requireEmployer(), searchParams]);
  const firstName = (profile.preferred_name || profile.full_name || "").split(" ")[0];
  const { counts, ...progress } = await getDashboard(organisation.id, {
    canInvite: isOrganisationAdmin,
    status: organisation.status,
  });

  const verified = organisation.status === "verified";
  // A new organisation is told about its checks as the first of its first steps. Any other
  // organisation that is not verified is told on its own.
  const steps = firstSteps({ ...progress, status: organisation.status, canInvite: isOrganisationAdmin });
  const unverified = steps ? null : notVerified(organisation.status, progress.checksSent);
  const waiting = waitingForYou(counts);

  const tile = (key: CountKey, loud: boolean) => (
    <CountTile
      key={key}
      href={countLink(key)}
      count={counts[key]}
      label={countLabel(key, counts[key])}
      hint={countHint(key, verified)}
      loud={loud}
    />
  );

  return (
    <>
      <FlashNotice notice={notice} />
      <PageHeader title={firstName ? `Hello, ${firstName}` : "Dashboard"} lead={organisation.name} />
      <div className="space-y-10">
        {steps ? <FirstSteps steps={steps} /> : null}
        {unverified ? (
          <Card>
            <CardTitle>{unverified.title}</CardTitle>
            <p className="mt-2 max-w-prose text-sm">{unverified.meaning}</p>
            <p className="mt-4">
              <ButtonLink href={unverified.link.href}>{unverified.link.label}</ButtonLink>
            </p>
          </Card>
        ) : null}

        <section aria-labelledby="waiting-for-you">
          <h2 id="waiting-for-you" className="text-lg font-semibold">
            Waiting for you
          </h2>
          {/* Always one line, whatever it says, so the numbers below do not move about. */}
          <p className="mt-1 text-sm text-muted">
            {waiting === 0 ? "Nothing is waiting for you at the moment." : "These need something from you."}
          </p>
          <ul className="mt-4 grid gap-4 sm:grid-cols-3">{WAITING_FOR_YOU.map((key) => tile(key, true))}</ul>
        </section>

        <section aria-labelledby="where-things-stand">
          <h2 id="where-things-stand" className="text-lg font-semibold">
            Where things stand
          </h2>
          <ul className="mt-4 grid gap-4 sm:grid-cols-3">{WHERE_THINGS_STAND.map((key) => tile(key, false))}</ul>
        </section>

        <Card>
          <CardTitle>Your organisation</CardTitle>
          <p className="mt-3 flex flex-wrap items-center gap-3">
            <span className="font-semibold text-navy">{organisation.name}</span>
            <StatusBadge status={organisation.status} labels={VERIFICATION_STATUS_BADGE} />
          </p>
          <p className="mt-4 text-sm">
            <TextLink href="/employer/organisation">See your organisation&apos;s details</TextLink>
          </p>
        </Card>
      </div>
    </>
  );
}
