import type { Route } from "next";
import type { ListingStatus } from "./filters";

// Addresses of the listing pages. Links and redirects are type-checked against the real
// routes, and an address with an id in it has to be marked as a Route by hand, so that is
// done once, here.

// A path with a query string, leaving out anything that is not set.
export function withQuery(path: string, query: Record<string, string | number | undefined>): Route {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) {
    if (value !== undefined) params.set(name, String(value));
  }
  const search = params.toString();
  return (search ? `${path}?${search}` : path) as Route;
}

// The list of listings. Page 1 is left out of the address.
export function listingsLink(options: { status?: ListingStatus; page?: number } = {}): Route {
  return withQuery("/employer/listings", {
    status: options.status,
    page: options.page && options.page > 1 ? options.page : undefined,
  });
}

export function listingLink(id: string, notice?: string): Route {
  return withQuery(`/employer/listings/${id}`, { notice });
}

export const editListingLink = (id: string) => `/employer/listings/${id}/edit` as Route;
export const closeListingLink = (id: string) => `/employer/listings/${id}/close` as Route;
export const deleteListingLink = (id: string) => `/employer/listings/${id}/delete` as Route;
