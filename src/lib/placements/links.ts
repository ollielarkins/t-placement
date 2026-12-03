import type { Route } from "next";
import { withQuery } from "@/lib/listings/links";

// Addresses of the placement pages (see src/lib/listings/links.ts for why they are built here).

// One placement. `fragment` jumps to a part of the page, such as its messages.
export function placementLink(id: string, notice?: string, fragment?: string): Route {
  const link = withQuery(`/employer/placements/${id}`, { notice });
  return (fragment ? `${link}#${fragment}` : link) as Route;
}
