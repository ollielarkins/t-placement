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

export type RecordLinkOptions = {
  // The key of a message to show at the top of the page (see notices.ts).
  notice?: string;
  // "all" shows every message on the thread, not only the latest.
  messages?: "all";
  // Jumps to a part of the page, such as "messages".
  fragment?: string;
};

// One application.
export function applicationLink(id: string, options: RecordLinkOptions = {}): Route {
  const link = withQuery(`/employer/applications/${id}`, { notice: options.notice, messages: options.messages });
  return (options.fragment ? `${link}#${options.fragment}` : link) as Route;
}

export const offerLink = (id: string) => `/employer/applications/${id}/offer` as Route;
export const notSuccessfulLink = (id: string) => `/employer/applications/${id}/not-successful` as Route;
