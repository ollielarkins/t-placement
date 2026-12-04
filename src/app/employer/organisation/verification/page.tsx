import type { Metadata, Route } from "next";
import { notFound } from "next/navigation";
import { FlashNotice } from "@/components/flash";
import { CheckStep } from "@/components/trust/check-step";
import { DocumentTable } from "@/components/trust/documents";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardTitle, Details, Notice, PageHeader, StatusBadge, TextLink } from "@/components/ui/display";
import { ActionForm, SubmitButton } from "@/components/ui/form";
import { requireEmployer } from "@/lib/auth/session";
import {
  checklistFor,
  documentState,
  insuranceWarning,
  londonDate,
  nothingLeftToDo,
  type DocumentSummary,
} from "@/lib/documents/checklist";
import { VERIFICATION_NOTICES } from "@/lib/documents/notices";
import { getVerification, listDocuments } from "@/lib/documents/queries";
import { formatDate, todayInLondon } from "@/lib/format";
import { DOCUMENT_KINDS, VERIFICATION_STATUS_BADGE } from "@/lib/labels";
import { askToBeCheckedAgain } from "./actions";

export const metadata: Metadata = { title: "Checks and documents" };

const CONTACT = "contact@tplacement.co.uk";

// The gate between an employer and students: nothing an employer lists can be seen until
// T-Placement has verified it. This page says exactly what we need, shows what has been
// given and where each thing stands, and links to the small pages where an organisation
// admin provides it. Other members see the same page with nothing to press.
export default async function VerificationPage({ searchParams }: PageProps<"/employer/organisation/verification">) {
  const [{ organisation: mine, isOrganisationAdmin }, { notice }] = await Promise.all([requireEmployer(), searchParams]);
  const [organisation, documents] = await Promise.all([getVerification(mine.id), listDocuments(mine.id)]);
  if (!organisation) notFound();

  const today = todayInLondon();
  const employer = organisation.employer;
  const checklist = checklistFor(employer, documents, today);
  const warning = insuranceWarning(documents, today);
  // Once we have checked an organisation its name and numbers are fixed.
  const identityFixed = organisation.status === "verified" || organisation.status === "suspended";

  const ofKind = (kind: DocumentSummary["kind"]) => documents.filter((document) => document.kind === kind);
  const insurance = ofKind("insurance");
  const riskAssessments = ofKind("risk_assessment");
  const others = documents.filter((document) => document.kind !== "insurance" && document.kind !== "risk_assessment");

  // Only an admin can delete, and only until we have checked the document.
  const deleteLink = isOrganisationAdmin
    ? (document: DocumentSummary) =>
        document.checked_at ? null : (
          <TextLink href={`/employer/organisation/verification/documents/${document.id}/delete` as Route}>
            Delete<span className="sr-only"> {document.file_name}</span>
          </TextLink>
        )
    : undefined;

  return (
    <>
      <FlashNotice notice={notice} messages={VERIFICATION_NOTICES} />
      <PageHeader
        title="Checks and documents"
        lead="We check every employer before students can see its listings."
        back={{ href: "/employer/organisation", label: organisation.name }}
      />

      {warning ? (
        <div className="mb-6">
          <Notice
            tone="warning"
            title={
              warning.kind === "expired"
                ? `Your employer's liability insurance ran out on ${formatDate(warning.expiresOn)}`
                : `Your employer's liability insurance runs out on ${formatDate(warning.expiresOn)}`
            }
          >
            {warning.replacementUploadedOn ? (
              <p>
                You uploaded a new certificate on {formatDate(warning.replacementUploadedOn)}. It is waiting to be
                checked.
              </p>
            ) : isOrganisationAdmin ? (
              <p>
                {warning.kind === "expired" ? "Upload your new certificate." : "Upload your new certificate before then."}{" "}
                <TextLink href="/employer/organisation/verification/insurance">Upload a certificate</TextLink>
              </p>
            ) : (
              <p>Ask one of your organisation&apos;s admins to upload the new certificate.</p>
            )}
          </Notice>
        </div>
      ) : null}

      <Card>
        <CardTitle>Where things stand</CardTitle>
        <p className="mt-3">
          <StatusBadge status={organisation.status} labels={VERIFICATION_STATUS_BADGE} />
        </p>
        <div className="mt-3 space-y-3 text-sm">
          {organisation.status === "pending" ? (
            <>
              {nothingLeftToDo(checklist) ? (
                <p>
                  You have given us everything we need. There is nothing more for you to do: we will check it and send
                  you a notification.
                </p>
              ) : (
                <p>We cannot verify your organisation yet. Give us everything marked &ldquo;To do&rdquo; below.</p>
              )}
              {organisation.status_note ? (
                <p>
                  <span className="font-semibold text-navy">You asked us to check again. The reason we gave last time:</span>{" "}
                  {organisation.status_note}
                </p>
              ) : null}
            </>
          ) : null}

          {organisation.status === "verified" ? (
            <p>
              {organisation.verified_at
                ? `We verified your organisation on ${formatDate(londonDate(organisation.verified_at))}.`
                : "We have verified your organisation."}{" "}
              You can publish listings.
            </p>
          ) : null}

          {organisation.status === "rejected" ? (
            <>
              <p>We could not verify your organisation.</p>
              <p>
                <span className="font-semibold text-navy">Reason:</span> {organisation.status_note || "No reason was given."}
              </p>
              {isOrganisationAdmin ? (
                <>
                  <p>Change what the reason asks for, then ask us to check again.</p>
                  <ActionForm action={askToBeCheckedAgain} className="space-y-3">
                    <SubmitButton pendingLabel="Sending">Ask us to check again</SubmitButton>
                  </ActionForm>
                </>
              ) : (
                <p>
                  Only your organisation&apos;s admins can change what the reason asks for and ask us to check again.
                </p>
              )}
            </>
          ) : null}

          {organisation.status === "suspended" ? (
            <>
              <p>Your organisation is suspended. Your listings are hidden from students.</p>
              <p>
                <span className="font-semibold text-navy">Reason:</span> {organisation.status_note || "No reason was given."}
              </p>
              <p>
                To talk to us about this, email{" "}
                <a href={`mailto:${CONTACT}`} className="font-semibold text-teal-dark underline underline-offset-4">
                  {CONTACT}
                </a>
                .
              </p>
            </>
          ) : null}
        </div>
      </Card>

      <h2 className="mb-4 mt-10 text-xl font-semibold">What we need</h2>
      <ol className="space-y-4">
        <CheckStep number={1} title="A Companies House or registered charity number" status={checklist.registration}>
          {checklist.registration === "done" ? (
            <Details
              rows={[
                ...(employer?.companies_house_number ? [["Companies House number", employer.companies_house_number] as const] : []),
                ...(employer?.charity_number ? [["Registered charity number", employer.charity_number] as const] : []),
              ]}
            />
          ) : (
            <p>
              Add one if your organisation has one. We use it to check your organisation is who it says it is.
            </p>
          )}
          {identityFixed ? (
            <p className="text-muted">
              These numbers are fixed now that we have checked your organisation. To change them, email {CONTACT}.
            </p>
          ) : isOrganisationAdmin ? (
            <p>
              <TextLink href="/employer/organisation/edit">
                {checklist.registration === "done" ? "Change your organisation's details" : "Add a number to your organisation's details"}
              </TextLink>
            </p>
          ) : null}
        </CheckStep>

        <CheckStep number={2} title="A safeguarding lead" status={checklist.safeguardingLead}>
          <p>The person colleges and T-Placement contact about a student&apos;s safety or welfare.</p>
          {employer?.safeguarding_lead_name || employer?.safeguarding_lead_email ? (
            <Details
              rows={[
                ["Name", employer.safeguarding_lead_name],
                ["Email address", employer.safeguarding_lead_email],
                ["Phone number", employer.safeguarding_lead_phone],
              ]}
            />
          ) : null}
          {isOrganisationAdmin ? (
            <p>
              <ButtonLink href="/employer/organisation/verification/safeguarding-lead" variant="secondary">
                {checklist.safeguardingLead === "done" ? "Change the safeguarding lead" : "Add a safeguarding lead"}
              </ButtonLink>
            </p>
          ) : null}
        </CheckStep>

        <CheckStep number={3} title={DOCUMENT_KINDS.insurance} status={checklist.insurance}>
          <p>Upload your certificate and tell us the date it runs out.</p>
          {insurance.length > 0 ? (
            <DocumentTable
              caption="Insurance certificates you have uploaded"
              documents={insurance}
              today={today}
              showExpiry
              action={deleteLink}
            />
          ) : null}
          {insurance.some((document) => documentState(document, today) === "expired") && checklist.insurance === "todo" ? (
            <p>The insurance we have for you has run out, so we need your new certificate.</p>
          ) : null}
          {isOrganisationAdmin ? (
            <p>
              <ButtonLink href="/employer/organisation/verification/insurance" variant="secondary">
                {insurance.length > 0 ? "Upload a new certificate" : "Upload a certificate"}
              </ButtonLink>
            </p>
          ) : null}
        </CheckStep>

        <CheckStep number={4} title="A risk assessment" status={checklist.riskAssessment}>
          <p>Upload your risk assessment.</p>
          {riskAssessments.length > 0 ? (
            <DocumentTable
              caption="Risk assessments you have uploaded"
              documents={riskAssessments}
              today={today}
              action={deleteLink}
            />
          ) : null}
          {isOrganisationAdmin ? (
            <p>
              <ButtonLink href="/employer/organisation/verification/risk-assessment" variant="secondary">
                {riskAssessments.length > 0 ? "Upload a new risk assessment" : "Upload a risk assessment"}
              </ButtonLink>
            </p>
          ) : null}
        </CheckStep>
      </ol>

      {others.length > 0 ? (
        <Card className="mt-6">
          <CardTitle>Other documents</CardTitle>
          <div className="mt-4">
            <DocumentTable caption="Other documents you have uploaded" documents={others} today={today} action={deleteLink} />
          </div>
        </Card>
      ) : null}

      {isOrganisationAdmin ? null : (
        <div className="mt-6">
          <Notice title="Only your organisation's admins can change anything on this page">
            You can see who they are on the <TextLink href="/employer/team">Team page</TextLink>.
          </Notice>
        </div>
      )}
    </>
  );
}
