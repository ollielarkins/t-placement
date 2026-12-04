import { Card, Details } from "@/components/ui/display";
import { formatDate, REGIONS } from "@/lib/format";
import { PLACEMENT_PATTERNS, REMOTE_MODES } from "@/lib/labels";
import type { Listing } from "@/lib/listings/queries";
import { addressLine, dateRange, placesCount } from "@/lib/listings/words";

// The listing as a student will read it: who it is with, where, when, how many hours and
// what they will do. Anything not filled in yet shows as "Not given", so gaps are easy to spot.
export function ListingPreview({ listing, organisationName }: { listing: Listing; organisationName: string }) {
  const address = [addressLine(listing), listing.region ? REGIONS[listing.region] : null].filter(Boolean).join(", ");
  const when = dateRange(listing.start_date, listing.end_date);
  return (
    <Card>
      <p className="text-sm text-muted">This is what students see.</p>
      <h2 className="mt-3 text-2xl font-bold">{listing.title}</h2>
      <p className="mt-1 text-base text-charcoal">{organisationName}</p>
      <div className="mt-4">
        <Details
          rows={[
            ["Route", listing.route?.name],
            [
              "T Level subjects",
              listing.subjects.length > 0 ? (
                <ul className="space-y-1">
                  {listing.subjects.map((subject) => (
                    <li key={subject}>{subject}</li>
                  ))}
                </ul>
              ) : null,
            ],
            [
              "Where",
              <>
                {REMOTE_MODES[listing.remote_mode]}
                {address ? <span className="block">{address}</span> : null}
              </>,
            ],
            [
              "When",
              when || listing.pattern ? (
                <>
                  {when}
                  {listing.pattern ? <span className="block">{PLACEMENT_PATTERNS[listing.pattern]}</span> : null}
                </>
              ) : null,
            ],
            ["Hours", `${listing.hours_total} hours in total`],
            ["Places", placesCount(listing.places)],
            ["Apply by", listing.closing_date ? formatDate(listing.closing_date) : "No closing date"],
          ]}
        />
      </div>
      <h3 className="mt-6 text-base font-semibold">About the placement</h3>
      {listing.description ? (
        <p className="mt-2 whitespace-pre-wrap break-words text-base">{listing.description}</p>
      ) : (
        <p className="mt-2 text-sm text-muted">Not given</p>
      )}
    </Card>
  );
}
