import type { Route } from "next";
import type { RecordLinkOptions } from "@/lib/applications/links";
import { withQuery } from "@/lib/listings/links";
import type { PlacementFilter } from "./filters";

// Addresses of the placement pages (see src/lib/listings/links.ts for why they are built here).

// The list of placements. Current placements are where the list opens, and page 1 is the
// first page, so neither is written into the address.
export function placementsLink(options: { status?: PlacementFilter; page?: number } = {}): Route {
  return withQuery("/employer/placements", {
    status: options.status && options.status !== "current" ? options.status : undefined,
    page: options.page && options.page > 1 ? options.page : undefined,
  });
}

export type PlacementLinkOptions = RecordLinkOptions & {
  // "all" shows every confirmed day of hours, not only the latest.
  hours?: "all";
  // After hours are confirmed: when the first and the last of them were, so the page can
  // say exactly which they were (see hoursConfirmedIn in hours.ts).
  since?: number;
  until?: number;
};

// One placement.
export function placementLink(id: string, options: PlacementLinkOptions = {}): Route {
  const link = withQuery(`/employer/placements/${id}`, {
    notice: options.notice,
    since: options.since,
    until: options.until,
    messages: options.messages,
    hours: options.hours,
  });
  return (options.fragment ? `${link}#${options.fragment}` : link) as Route;
}

export const pausePlacementLink = (id: string) => `/employer/placements/${id}/pause` as Route;
export const endPlacementLink = (id: string) => `/employer/placements/${id}/end-early` as Route;
export const completePlacementLink = (id: string) => `/employer/placements/${id}/complete` as Route;

// Asking the student to check one day's hours.
export const queryHoursLink = (id: string, entryId: string) => `/employer/placements/${id}/hours/${entryId}/query` as Route;

// "Report a concern" about a placement. With `sent`, the page confirms that report was received.
export function reportConcernLink(id: string, sent?: string): Route {
  return withQuery(`/employer/placements/${id}/report`, { sent });
}
