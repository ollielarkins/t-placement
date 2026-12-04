import { formatDate } from "@/lib/format";

// Small pieces of wording about listings, kept together so every page says the same thing
// the same way.

// "18 January 2027 to 30 April 2027", or whatever part of that is known.
export function dateRange(start: string | null, end: string | null): string {
  if (start && end) return start === end ? formatDate(start) : `${formatDate(start)} to ${formatDate(end)}`;
  if (start) return `From ${formatDate(start)}`;
  if (end) return `Until ${formatDate(end)}`;
  return "";
}

// The address on one line, leaving out whatever has not been filled in.
export function addressLine(place: { address_line1: string | null; town: string | null; postcode: string | null }): string {
  return [place.address_line1, place.town, place.postcode].filter(Boolean).join(", ");
}

// "1 place" or "3 places".
export function placesCount(places: number): string {
  return places === 1 ? "1 place" : `${places} places`;
}

// "3 applications, 2 new", for the list of listings and the listing page.
export function applicationsCount(total: number, fresh: number): string {
  if (total === 0) return "No applications yet";
  const all = total === 1 ? "1 application" : `${total} applications`;
  return fresh > 0 ? `${all}, ${fresh} new` : all;
}

// Why a listing closed by itself: every place has been taken by a student accepting an offer.
// Returns nothing when there are still places.
export function placesFilled(places: number, accepted: number): string | null {
  if (accepted < places) return null;
  return places === 1 ? "The only place is filled." : `All ${places} places are filled.`;
}

// Why the number of places cannot be made smaller than this: students already hold them.
export function tooFewPlaces(accepted: number): string {
  return accepted === 1
    ? "1 student has already accepted a place. Enter 1 or more."
    : `${accepted} students have already accepted a place. Enter ${accepted} or more.`;
}

// Where the places on a listing stand, for the pages where an offer is made or weighed up:
// how many are taken, and how many offers are out that could still take one.
export function placesSummary(places: number, accepted: number, offered: number): string {
  const filled = accepted === 0 ? "none filled" : `${accepted} filled`;
  const waiting = offered === 0 ? "" : offered === 1 ? ", 1 offer waiting for an answer" : `, ${offered} offers waiting for an answer`;
  return `${placesCount(places)} on this listing: ${filled}${waiting}.`;
}
