import type { Route } from "next";
import { ButtonLink } from "@/components/ui/button";
import { ActionForm, SubmitButton, TextAreaField, type FormAction } from "@/components/ui/form";
import { REASON_MAX } from "@/lib/admin/forms";

type ReasonFormProps = {
  action: FormAction;
  organisationId: string;
  // The employer's status as this page showed it. The action refuses if it has changed.
  seenStatus: string;
  // Who reads the reason and what it should say.
  hint: string;
  submitLabel: string;
  pendingLabel: string;
  cancelHref: Route;
};

// The form for a decision that needs a reason: rejecting or suspending an employer.
export function ReasonForm({ action, organisationId, seenStatus, hint, submitLabel, pendingLabel, cancelHref }: ReasonFormProps) {
  return (
    <ActionForm action={action}>
      <input type="hidden" name="organisation_id" value={organisationId} />
      <input type="hidden" name="seen_status" value={seenStatus} />
      <TextAreaField name="reason" label="Reason" hint={hint} rows={5} maxLength={REASON_MAX} />
      <div className="flex flex-wrap gap-3">
        <SubmitButton variant="danger" pendingLabel={pendingLabel}>
          {submitLabel}
        </SubmitButton>
        <ButtonLink href={cancelHref} variant="secondary">
          Cancel
        </ButtonLink>
      </div>
    </ActionForm>
  );
}
