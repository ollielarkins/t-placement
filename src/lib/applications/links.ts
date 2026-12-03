import type { Route } from "next";
import { withQuery } from "@/lib/listings/links";
import type { ApplicationFilter } from "./filters";

// Addresses of the application pages (see src/lib/listings/links.ts for why they are built here).

// The list of applications. New applications are where the list opens, and page 1 is the
// first page, so neither is written into the address.
export function applicationsLink(options: { status?: ApplicationFilter; listing?: string; page?: number } = {}): Route {
  return withQuery("/employer/applications", {
    status: options.status && options.status !== "applied" ? options.status : undefined,
    listing: options.listing,
    page: options.page && options.page > 1 ? options.page : undefined,
  });
}

// One application. `fragment` jumps to a part of the page, such as its messages.
export function applicationLink(id: string, notice?: string, fragment?: string): Route {
  const link = withQuery(`/employer/applications/${id}`, { notice });
  return (fragment ? `${link}#${fragment}` : link) as Route;
}

export const offerLink = (id: string) => `/employer/applications/${id}/offer` as Route;
export const notSuccessfulLink = (id: string) => `/employer/applications/${id}/not-successful` as Route;
