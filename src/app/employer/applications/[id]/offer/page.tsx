import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { HiddenFields } from "@/components/pipeline/action-button";
import { ButtonLink } from "@/components/ui/button";
import { Card, PageHeader } from "@/components/ui/display";
import { ActionForm, SubmitButton } from "@/components/ui/form";
import { applicationLink } from "@/lib/applications/links";
import { getApplication } from "@/lib/applications/queries";
import { requireEmployer } from "@/lib/auth/session";
import { placesSummary } from "@/lib/listings/words";
import { makeOffer } from "../../actions";

export const metadata: Metadata = { title: "Make an offer" };

// An offer goes to the student straight away and they can accept it at once, so it is
// confirmed here, with where the listing's places stand, rather than made from a button on
// the application page.
export default async function OfferPage({ params }: PageProps<"/employer/applications/[id]/offer">) {
  const [{ organisation }, { id }] = await Promise.all([requireEmployer(), params]);
  const application = await getApplication(organisation.id, id);
  if (!application) notFound();
  const { places } = application;
  // Only a new or shortlisted application can be offered a place, and only while one is
  // free. For anything else, the application page says where things stand.
  const undecided = application.status === "applied" || application.status === "shortlisted";
  if (!undecided || places.accepted >= places.total) redirect(applicationLink(application.id));

  return (
    <>
      <PageHeader
        title={`Make an offer to ${application.student.name}?`}
        lead={application.listing.title}
        back={{ href: applicationLink(application.id), label: "the application" }}
      />
      <Card className="max-w-2xl">
        <div className="space-y-3 text-base">
          <p>The student will be told straight away and can accept the offer.</p>
          <p>When they accept, a placement is created. It can start once their college has approved it.</p>
          <p>{placesSummary(places.total, places.accepted, places.offered)}</p>
          {places.accepted + places.offered >= places.total ? (
            <p>There are already offers out for every place that is left. A student can only accept while a place is free.</p>
          ) : null}
          <p>You can withdraw the offer until the student accepts it.</p>
        </div>
        <div className="mt-6">
          <ActionForm action={makeOffer}>
            <HiddenFields fields={{ application_id: application.id }} />
            <div className="flex flex-wrap gap-3">
              <SubmitButton>Make the offer</SubmitButton>
              <ButtonLink href={applicationLink(application.id)} variant="secondary">
                Cancel
              </ButtonLink>
            </div>
          </ActionForm>
        </div>
      </Card>
    </>
  );
}
