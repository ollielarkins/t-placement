import { ButtonLink } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/display";
import { reportConcernLink } from "@/lib/placements/links";
import { CALL_999 } from "@/lib/placements/words";

// On every placement page, whatever the placement's status: where to go with a worry about
// the student or about how anyone on the placement has behaved.
export function ConcernCard({ placementId }: { placementId: string }) {
  return (
    <Card>
      <CardTitle>Worried about something?</CardTitle>
      <p className="mt-3 text-sm">
        If you are worried about this student&apos;s safety or wellbeing, or about how anyone has behaved, tell us.
      </p>
      <p className="mt-4">
        <ButtonLink href={reportConcernLink(placementId)} variant="secondary">
          Report a concern
        </ButtonLink>
      </p>
      <Emergency className="mt-4" />
    </Card>
  );
}

// Said wherever a concern can be raised. It is not a live "alert" for screen readers: it is
// part of the page, read in its place.
export function Emergency({ className = "" }: { className?: string }) {
  return (
    <p className={`rounded-md border-l-4 border-alert bg-alert-tint px-4 py-3 text-base font-semibold text-navy ${className}`}>
      {CALL_999}
    </p>
  );
}
