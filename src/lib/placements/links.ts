import type { Route } from "next";
import type { RecordLinkOptions } from "@/lib/applications/links";
import { withQuery } from "@/lib/listings/links";

// Addresses of the placement pages (see src/lib/listings/links.ts for why they are built here).

// One placement.
export function placementLink(id: string, options: RecordLinkOptions = {}): Route {
  const link = withQuery(`/employer/placements/${id}`, { notice: options.notice, messages: options.messages });
  return (options.fragment ? `${link}#${options.fragment}` : link) as Route;
}
