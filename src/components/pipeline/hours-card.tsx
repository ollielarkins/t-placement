import type { Route } from "next";
import type { ReactNode } from "react";
import { confirmHours } from "@/app/employer/placements/[id]/hours/actions";
import { ActionButton } from "@/components/pipeline/action-button";
import { Card, Notice, StatusBadge, Table, Td, TextLink } from "@/components/ui/display";
import { ActionForm, SubmitButton } from "@/components/ui/form";
import { dayOf } from "@/lib/applications/words";
import { formatDate } from "@/lib/format";
import { HOURS_STATUS } from "@/lib/labels";
import { canQueryHours, type PlacementStatus } from "@/lib/placements/filters";
import { HOURS_FIELD, shownHoursField } from "@/lib/placements/form";
import type { HoursEntry, HoursLog } from "@/lib/placements/hours";
import { queryHoursLink } from "@/lib/placements/links";
import type { HoursNotice } from "@/lib/placements/notices";
import {
  confirmAllLabel,
  formatHours,
  hoursCount,
  hoursOverDays,
  hoursProgress,
  noHoursYet,
  totalHours,
} from "@/lib/placements/words";

type HoursCardProps = {
  placement: { id: string; status: PlacementStatus; hours_target: number };
  // From getHoursLog() in src/lib/placements/hours.ts.
  log: HoursLog;
  // What to say straight after hours were confirmed or queried (getHoursOutcome).
  outcome: HoursNotice | null;
  // This page's address with every confirmed day listed, for when only the latest are.
  allHref: Route;
  // True when every confirmed day was asked for.
  showingAll: boolean;
};

// The hours a student has logged against a placement: how far the confirmed hours have got
// towards the target, the days waiting for the employer to confirm or query, the days the
// student has been asked to check, and the days already confirmed.
//
// It can be linked to as #hours, which is where the page lands after hours are confirmed.
export function HoursCard({ placement, log, outcome, allHref, showingAll }: HoursCardProps) {
  const { totals } = log;
  const nothingLogged = totals.confirmedDays + totals.waitingDays + totals.queriedDays === 0;
  const mayQuery = canQueryHours(placement.status);
  // What the "confirm all" button will confirm: the days listed, which may not be every day waiting.
  const listed = totalHours(log.waiting);

  return (
    <Card>
      <h2 id="hours" className="scroll-mt-6 text-lg font-semibold">
        Hours
      </h2>
      {outcome?.done ? (
        <div className="mt-4">
          <Notice tone="success" title={outcome.done} />
        </div>
      ) : null}
      {outcome?.problem ? (
        <div className="mt-4">
          <Notice tone="warning" title={outcome.problem} />
        </div>
      ) : null}

      <div className="mt-4">
        {/* Styled through the stylesheet (the security policy allows no inline styles): a
            pale track with the brand's dark teal for what is done. */}
        <progress
          className="block h-3 w-full appearance-none overflow-hidden rounded-full bg-line [&::-moz-progress-bar]:bg-teal-dark [&::-webkit-progress-bar]:bg-line [&::-webkit-progress-value]:bg-teal-dark"
          max={placement.hours_target}
          value={Math.min(totals.confirmed, placement.hours_target)}
          aria-label="Hours confirmed towards the target"
        />
        <p className="mt-2 text-base font-semibold text-navy">{hoursProgress(totals.confirmed, placement.hours_target)}</p>
        {nothingLogged ? <p className="mt-1 text-sm text-muted">{noHoursYet(placement.status)}</p> : null}
        {totals.waitingDays > 0 ? (
          <p className="mt-1 text-sm">{hoursOverDays(totals.waiting, totals.waitingDays)} waiting for you to confirm.</p>
        ) : null}
        {totals.queriedDays > 0 ? (
          <p className="mt-1 text-sm">{hoursOverDays(totals.queried, totals.queriedDays)} queried with the student.</p>
        ) : null}
      </div>

      {log.waiting.length > 0 ? (
        <Group title="Waiting for you to confirm">
          {totals.waitingDays > log.waiting.length ? (
            <p className="mb-3 text-sm">
              Showing the earliest {log.waiting.length} of {totals.waitingDays} days. Confirm or query these to see the rest.
            </p>
          ) : null}
          <Table caption="Hours waiting for you to confirm" head={["Date", "Hours", "Student's note", "Status", "Your answer"]}>
            {log.waiting.map((entry) => (
              <EntryRow key={entry.id} entry={entry}>
                <ConfirmButton placementId={placement.id} entry={entry} />
                {mayQuery ? (
                  <p className="mt-2">
                    <TextLink href={queryHoursLink(placement.id, entry.id)}>
                      Query<span className="sr-only"> the hours for {formatDate(entry.work_date)}</span>
                    </TextLink>
                  </p>
                ) : null}
              </EntryRow>
            ))}
          </Table>
          {log.waiting.length > 1 ? (
            <div className="mt-4">
              <ActionForm action={confirmHours} className="space-y-3">
                <input type="hidden" name="placement_id" value={placement.id} />
                {log.waiting.map((entry) => (
                  <input key={entry.id} type="hidden" name={HOURS_FIELD} value={shownHoursField(entry)} />
                ))}
                <SubmitButton variant="secondary">
                  {confirmAllLabel(listed.waitingDays, listed.waiting, totals.waitingDays)}
                </SubmitButton>
              </ActionForm>
            </div>
          ) : null}
          <p className="mt-3 text-sm text-muted">Hours cannot be changed once you have confirmed them.</p>
        </Group>
      ) : null}

      {log.queried.length > 0 ? (
        <Group title="Queried with the student">
          <p className="mb-3 text-sm text-muted">
            The student has been asked to check these days. A day they send again comes back to you to confirm.
          </p>
          <Table caption="Hours queried with the student" head={["Date", "Hours", "Student's note", "Status", "Your answer"]}>
            {log.queried.map((entry) => (
              <EntryRow key={entry.id} entry={entry}>
                <ConfirmButton placementId={placement.id} entry={entry} />
              </EntryRow>
            ))}
          </Table>
          {totals.queriedDays > log.queried.length ? (
            <p className="mt-3 text-sm">
              Showing the earliest {log.queried.length} of {totals.queriedDays} queried days.
            </p>
          ) : null}
        </Group>
      ) : null}

      {log.confirmed.length > 0 ? (
        <Group title="Confirmed">
          {totals.confirmedDays > log.confirmed.length ? (
            <p className="mb-3 text-sm">
              Showing the latest {log.confirmed.length} of {totals.confirmedDays} confirmed days.{" "}
              {showingAll ? null : <TextLink href={allHref}>Show all confirmed days</TextLink>}
            </p>
          ) : null}
          <Table caption="Confirmed hours" head={["Date", "Hours", "Student's note", "Status"]}>
            {log.confirmed.map((entry) => (
              <EntryRow key={entry.id} entry={entry} />
            ))}
          </Table>
        </Group>
      ) : null}
    </Card>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mt-8">
      <h3 className="mb-3 text-base font-semibold">{title}</h3>
      {children}
    </div>
  );
}

// One day's hours. `children` is what the employer can do about the day, if anything.
function EntryRow({ entry, children }: { entry: HoursEntry; children?: ReactNode }) {
  return (
    <tr>
      <Td className="whitespace-nowrap">{formatDate(entry.work_date)}</Td>
      <Td>{formatHours(entry.hours)}</Td>
      <Td className="max-w-xs whitespace-pre-wrap break-words">
        {entry.note ? entry.note : <span className="text-muted">No note</span>}
      </Td>
      <Td>
        <span className="whitespace-nowrap">
          <StatusBadge status={entry.status} labels={HOURS_STATUS} />
        </span>
        {entry.status === "confirmed" && entry.reviewed_at ? (
          <span className="mt-1 block text-muted">on {dayOf(entry.reviewed_at)}</span>
        ) : null}
        {entry.status === "queried" ? (
          <span className="mt-1 block max-w-xs whitespace-pre-wrap break-words">
            <span className="font-semibold text-navy">Asked{entry.reviewed_at ? ` on ${dayOf(entry.reviewed_at)}` : ""}:</span>{" "}
            {entry.review_note}
          </span>
        ) : null}
      </Td>
      {children === undefined ? null : <Td>{children}</Td>}
    </tr>
  );
}

// Confirms one day. The form sends the hours the page is showing, and the action leaves the
// day alone if the student has changed them since.
function ConfirmButton({ placementId, entry }: { placementId: string; entry: HoursEntry }) {
  return (
    <ActionButton action={confirmHours} fields={{ placement_id: placementId, [HOURS_FIELD]: shownHoursField(entry) }}>
      Confirm
      <span className="sr-only">
        {" "}
        {hoursCount(entry.hours)} for {formatDate(entry.work_date)}
      </span>
    </ActionButton>
  );
}
