import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FlashNotice } from "@/components/flash";
import { ActionButton } from "@/components/pipeline/action-button";
import { DocumentTable } from "@/components/trust/documents";
import { Card, CardTitle, Details, Notice, PageHeader, StatusBadge, Table, Td, TextLink } from "@/components/ui/display";
import { checkDocumentHref, queueHref } from "@/lib/admin/links";
import { ADMIN_NOTICES } from "@/lib/admin/notices";
import { stillNeeded, whatIsProvided } from "@/lib/admin/provided";
import { EMPLOYER_LISTINGS_SHOWN, getEmployer, listEmployerListings, listMembers, type EmployerListing } from "@/lib/admin/queries";
import { versionsOf } from "@/lib/admin/verify";
import { requireAdmin } from "@/lib/auth/session";
import { londonDate } from "@/lib/documents/checklist";
import { isUuid } from "@/lib/documents/files";
import { listDocuments } from "@/lib/documents/queries";
import { formatDate, REGIONS, SIZE_BAND_LABELS, todayInLondon } from "@/lib/format";
import {
  LISTING_STATUS,
  LISTING_STATUS_PAUSED_BY_TPLACEMENT,
  MEMBERSHIP_ROLES,
  PROVIDED_STATUS,
  VERIFICATION_STATUS_BADGE,
} from "@/lib/labels";
import { makeAdminAction, makeListingLiveAction, pauseListingAction } from "./actions";
import { Decision } from "./decision";

export const metadata: Metadata = { title: "Check an employer" };

// Everything an admin needs to decide whether an employer can be verified: who it says it
// is, who its people are, and the documents it has given us. Nothing here is kept between
// visits: every load reads the employer as it is at that moment, because the employer can
// change its details until it is verified.
export default async function AdminEmployerPage({ params, searchParams }: PageProps<"/admin/employers/[id]">) {
  const [, { id }, { notice }] = await Promise.all([requireAdmin(), params, searchParams]);
  if (!isUuid(id)) notFound();
  const organisation = await getEmployer(id);
  if (!organisation) notFound();
  const [documents, members, listings] = await Promise.all([
    listDocuments(organisation.id),
    listMembers(organisation.id),
    listEmployerListings(organisation.id),
  ]);

  // An organisation whose only admin's account was deleted has people and no admin. T-Placement
  // makes one of them its admin from here.
  const withoutAdmin = members.length > 0 && !members.some((member) => member.role === "admin");
  const today = todayInLondon();
  const employer = organisation.employer;
  const provided = whatIsProvided(employer, documents, today);
  const sizeBand = employer?.size_band as keyof typeof SIZE_BAND_LABELS | null | undefined;
  const address = [organisation.address_line1, organisation.address_line2, organisation.town, organisation.postcode]
    .filter(Boolean)
    .join(", ");

  return (
    <>
      <FlashNotice notice={notice} messages={ADMIN_NOTICES} />
      <PageHeader
        title={organisation.name}
        lead={`Signed up on ${formatDate(londonDate(organisation.created_at))}`}
        back={{ href: queueHref(organisation.status), label: "employer checks" }}
      />

      <div className="space-y-6">
        <Card>
          <CardTitle>Where it stands</CardTitle>
          <p className="mt-3">
            <StatusBadge status={organisation.status} labels={VERIFICATION_STATUS_BADGE} />
          </p>
          <div className="mt-3 space-y-2 text-sm">
            {organisation.status === "verified" && organisation.verified_at ? (
              <p>Verified on {formatDate(londonDate(organisation.verified_at))}.</p>
            ) : null}
            {organisation.status_note ? (
              <p>
                <span className="font-semibold text-navy">
                  {organisation.status === "pending"
                    ? "It was rejected before and has asked to be checked again. The reason given last time:"
                    : "Reason given to the employer:"}
                </span>{" "}
                {organisation.status_note}
              </p>
            ) : null}
          </div>
          <div className="mt-4">
            <Details
              rows={[
                ["Safeguarding lead", <StatusBadge key="lead" status={provided.safeguardingLead} labels={PROVIDED_STATUS} />],
                ["Insurance", <StatusBadge key="insurance" status={provided.insurance} labels={PROVIDED_STATUS} />],
                ["Risk assessment", <StatusBadge key="risk" status={provided.riskAssessment} labels={PROVIDED_STATUS} />],
                [
                  "Companies House or charity number",
                  <StatusBadge key="number" status={provided.registration} labels={PROVIDED_STATUS} />,
                ],
              ]}
            />
          </div>
        </Card>

        <Card>
          <CardTitle>Organisation details</CardTitle>
          <p className="mt-2 text-sm text-muted">Check the name and the numbers by hand before you verify.</p>
          <div className="mt-2">
            <Details
              rows={[
                ["Name", organisation.name],
                ["Companies House number", employer?.companies_house_number],
                ["Registered charity number", employer?.charity_number],
                ["Address", address],
                ["Region", organisation.region ? REGIONS[organisation.region] : null],
                // Shown as text, never as a link: nobody should follow an address an unchecked
                // employer typed in by pressing it on this page.
                ["Website", organisation.website ? <LongText key="website">{organisation.website}</LongText> : null],
                ["What it does", employer?.sector],
                ["Size", sizeBand ? SIZE_BAND_LABELS[sizeBand] : null],
              ]}
            />
          </div>
        </Card>

        <Card>
          <CardTitle>Safeguarding lead</CardTitle>
          <p className="mt-2 text-sm text-muted">
            The person colleges and T-Placement contact about a student&apos;s safety or welfare.
          </p>
          <div className="mt-2">
            <Details
              rows={[
                ["Name", employer?.safeguarding_lead_name],
                [
                  "Email address",
                  employer?.safeguarding_lead_email ? <LongText key="email">{employer.safeguarding_lead_email}</LongText> : null,
                ],
                ["Phone number", employer?.safeguarding_lead_phone],
              ]}
            />
          </div>
        </Card>

        <div id="people" className="scroll-mt-6">
          <Card>
            <CardTitle>People</CardTitle>
            {withoutAdmin ? (
              <div className="mt-4">
                <Notice tone="warning" title="This organisation has no admin">
                  Nobody in it can invite people or change roles. Make one of its people an admin.
                </Notice>
              </div>
            ) : null}
            <div className="mt-4">
              {members.length === 0 ? (
                <p className="text-sm">Nobody belongs to this organisation.</p>
              ) : (
                <Table
                  caption="People in this organisation"
                  head={["Name", "Email address", "Role", "Joined", ...(withoutAdmin ? ["Action"] : [])]}
                >
                  {members.map((member) => (
                    <tr key={member.user_id}>
                      <Td>{member.full_name || <span className="text-muted">No name given</span>}</Td>
                      <Td className="min-w-52 wrap-anywhere">{member.email}</Td>
                      <Td>{MEMBERSHIP_ROLES[member.role]}</Td>
                      <Td>{formatDate(londonDate(member.joined_at))}</Td>
                      {withoutAdmin ? (
                        <Td>
                          <ActionButton
                            action={makeAdminAction}
                            fields={{ organisation_id: organisation.id, user_id: member.user_id }}
                            variant="secondary"
                          >
                            Make admin<span className="sr-only"> ({member.full_name || member.email})</span>
                          </ActionButton>
                        </Td>
                      ) : null}
                    </tr>
                  ))}
                </Table>
              )}
            </div>
          </Card>
        </div>

        <Card>
          <CardTitle>Documents</CardTitle>
          <div className="mt-4">
            {documents.length === 0 ? (
              <p className="text-sm">This employer has not uploaded anything yet.</p>
            ) : (
              <DocumentTable
                caption="Documents this employer has uploaded, newest first"
                documents={documents}
                today={today}
                showKind
                showExpiry
                action={(document) =>
                  document.checked_at ? null : (
                    <TextLink href={checkDocumentHref(organisation.id, document.id)}>
                      Check this document<span className="sr-only"> {document.file_name}</span>
                    </TextLink>
                  )
                }
              />
            )}
          </div>
        </Card>

        <div id="listings" className="scroll-mt-6">
          <Card>
            <CardTitle>Listings</CardTitle>
            <p className="mt-2 text-sm text-muted">
              Live and paused listings, the most recently published first. A listing you pause here stays paused until
              T-Placement makes it live again: the employer cannot. Everyone in the organisation is told each time.
            </p>
            <div className="mt-4">
              {listings.total === 0 ? (
                <p className="text-sm">This employer has no live or paused listings.</p>
              ) : (
                <>
                  <Table caption="This employer's live and paused listings" head={["Listing", "Status", "Published", "Action"]}>
                    {listings.listings.map((listing) => (
                      <tr key={listing.id}>
                        <Td className="min-w-52 wrap-anywhere">{listing.title}</Td>
                        <Td>
                          <StatusBadge
                            status={listing.status}
                            labels={listing.pausedByTplacement ? LISTING_STATUS_PAUSED_BY_TPLACEMENT : LISTING_STATUS}
                          />
                        </Td>
                        <Td>{listing.published_at ? formatDate(londonDate(listing.published_at)) : null}</Td>
                        <Td>
                          <ListingAction organisationId={organisation.id} listing={listing} />
                        </Td>
                      </tr>
                    ))}
                  </Table>
                  {listings.total > listings.listings.length ? (
                    <p className="mt-3 text-sm text-muted">
                      Showing the {EMPLOYER_LISTINGS_SHOWN} most recently published of {listings.total} live and paused
                      listings.
                    </p>
                  ) : null}
                </>
              )}
            </div>
          </Card>
        </div>

        <Card>
          <CardTitle>Decision</CardTitle>
          <div className="mt-4">
            <Decision
              organisationId={organisation.id}
              status={organisation.status}
              seen={versionsOf(organisation)}
              needed={stillNeeded(provided)}
            />
          </div>
        </Card>
      </div>
    </>
  );
}

// What an admin can do with one listing: pause a live one, hold one the employer paused (so
// that only T-Placement can make it live), or make live again one T-Placement paused.
function ListingAction({ organisationId, listing }: { organisationId: string; listing: EmployerListing }) {
  const fields = { organisation_id: organisationId, listing_id: listing.id };
  const which = <span className="sr-only"> ({listing.title})</span>;
  if (listing.pausedByTplacement) {
    return (
      <ActionButton action={makeListingLiveAction} fields={fields} variant="secondary">
        Make live again{which}
      </ActionButton>
    );
  }
  return (
    <ActionButton action={pauseListingAction} fields={fields} variant="secondary">
      {listing.status === "live" ? "Pause listing" : "Hold it paused"}
      {which}
    </ActionButton>
  );
}

// A value with no spaces in it (a web address, an email address). It may break anywhere,
// so that a long one cannot push the page wider than a narrow screen.
function LongText({ children }: { children: string }) {
  return <span className="wrap-anywhere">{children}</span>;
}
