import type { ReactNode } from "react";
import { StatusBadge, type BadgeTone } from "@/components/ui/display";
import { CHECK_STEP_STATUS } from "@/lib/labels";

type StepStatus = keyof typeof CHECK_STEP_STATUS;

type CheckStepProps = {
  number: number;
  title: string;
  status: StepStatus;
  // The words for each status. T-Placement's own pages pass ADMIN_CHECK_STEP_STATUS.
  labels?: Record<StepStatus, { label: string; tone: BadgeTone }>;
  children?: ReactNode;
};

// One of the things an employer has to give us, with where it stands. The status is
// written in words beside the title, never shown by colour alone.
export function CheckStep({ number, title, status, labels = CHECK_STEP_STATUS, children }: CheckStepProps) {
  return (
    <li className="rounded-lg border border-line bg-white p-6">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <h3 className="text-lg font-semibold">
          {number}. {title}
        </h3>
        <StatusBadge status={status} labels={labels} />
      </div>
      {children ? <div className="mt-3 space-y-4 text-sm">{children}</div> : null}
    </li>
  );
}
