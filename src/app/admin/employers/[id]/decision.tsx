import type { Route } from "next";
import { ButtonLink } from "@/components/ui/button";
import { Notice } from "@/components/ui/display";
import { ActionForm, CheckboxField, SubmitButton } from "@/components/ui/form";
import { decisionsFor, type VerificationStatus } from "@/lib/admin/decisions";
import { VERSION_FIELDS, type SeenVersions } from "@/lib/admin/verify";
import { verifyEmployerAction } from "./actions";

type DecisionProps = {
  organisationId: string;
  status: VerificationStatus;
  // The versions of the details on this page, which the admin is vouching for. They are
  // sent back with the form. Null when the organisation has no employer details.
  seen: SeenVersions | null;
  // What is still missing before the employer can be verified. Empty when nothing is.
  needed: string[];
};

// What an admin can decide about this employer from the status it has now.
export function Decision({ organisationId, status, seen, needed }: DecisionProps) {
  const decisions = decisionsFor(status);
  const canVerify = decisions.includes("verify");
  const suspended = status === "suspended";

  return (
    <div className="space-y-6 text-sm">
      {/*
        The verify form is always here, even when there is nothing in it to press. When
        verifying is refused the page under it is read again, and what it then shows may no
        longer include the button (the insurance ran out, or a detail was taken away). The
        form staying in place is what keeps the reason for the refusal on the screen. It is
        only hidden when verifying is not on offer at all.
      */}
      <ActionForm action={verifyEmployerAction} className={canVerify ? "space-y-4" : "hidden"}>
        {status === "rejected" ? (
          <p>
            We told this employer we could not verify it. It can change its details and ask us to check again, which
            moves it back to Waiting. You can also verify it from here.
          </p>
        ) : null}

        {canVerify && needed.length > 0 ? (
          <Notice title={suspended ? "The suspension cannot be lifted yet" : "This employer cannot be verified yet"}>
            <p>It still needs:</p>
            <ul className="mt-1 list-disc pl-5">
              {needed.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </Notice>
        ) : null}

        {canVerify && needed.length === 0 ? (
          <>
            <p>
              {suspended
                ? "Lifting the suspension verifies this employer again. Listings that were paused stay paused until the employer makes them live."
                : "Verifying lets this employer publish listings that students can see."}
            </p>
            <input type="hidden" name="organisation_id" value={organisationId} />
            <input type="hidden" name="seen_status" value={status} />
            <input type="hidden" name={VERSION_FIELDS.organisation} value={seen?.organisation ?? ""} />
            <input type="hidden" name={VERSION_FIELDS.employer} value={seen?.employer ?? ""} />
            <CheckboxField
              name="confirm"
              label="I have checked this employer's details and read its documents"
              hint="The name, the numbers, the safeguarding lead, the insurance and the risk assessment, as they are on this page."
            />
            <SubmitButton pendingLabel="Verifying">{suspended ? "Lift the suspension" : "Verify employer"}</SubmitButton>
          </>
        ) : null}
      </ActionForm>

      {decisions.includes("reject") ? (
        <div className="border-t border-line pt-6">
          <p>If it should not be verified, say why. The employer reads your reason and can put things right.</p>
          <p className="mt-3">
            <ButtonLink href={`/admin/employers/${organisationId}/reject` as Route} variant="secondary">
              Reject this employer
            </ButtonLink>
          </p>
        </div>
      ) : null}

      {decisions.includes("suspend") ? (
        <div>
          <p>
            Suspending stops this employer publishing listings and pauses the ones that are live. You will be asked for
            a reason, which the employer reads.
          </p>
          <p className="mt-3">
            <ButtonLink href={`/admin/employers/${organisationId}/suspend` as Route} variant="secondary">
              Suspend this employer
            </ButtonLink>
          </p>
        </div>
      ) : null}
    </div>
  );
}
