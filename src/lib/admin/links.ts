import type { Route } from "next";
import type { VerificationStatus } from "./decisions";

// Addresses of T-Placement's own pages. Built in one place so pages, forms and redirects
// agree, and typed as routes because they are put together from parts.

// The queue of employers, on the tab for a status. The first tab and the first page have
// the plain address.
export function queueHref(status: VerificationStatus = "pending", page = 1): Route {
  const query = new URLSearchParams();
  if (status !== "pending") query.set("status", status);
  if (page > 1) query.set("page", String(page));
  const text = query.toString();
  return (text ? `/admin?${text}` : "/admin") as Route;
}

// One employer's page, optionally with a message to show once (see ADMIN_NOTICES).
export function employerHref(organisationId: string, notice?: string): Route {
  return `/admin/employers/${organisationId}${notice ? `?notice=${notice}` : ""}` as Route;
}

// The listings on one employer's page, after one of them has been paused or made live.
export function employerListingsHref(organisationId: string, notice: string): Route {
  return `/admin/employers/${organisationId}?notice=${notice}#listings` as Route;
}

// The people on one employer's page, after one of them has been made an admin.
export function employerPeopleHref(organisationId: string, notice: string): Route {
  return `/admin/employers/${organisationId}?notice=${notice}#people` as Route;
}

export function checkDocumentHref(organisationId: string, documentId: string): Route {
  return `/admin/employers/${organisationId}/documents/${documentId}/check` as Route;
}

// The list of concerns. After a concern has been moved on, the address also carries a
// message to show once (see ADMIN_NOTICES) and goes straight to that concern.
export function concernsHref(page = 1, after?: { notice: string; concernId: string }): Route {
  const query = new URLSearchParams();
  if (page > 1) query.set("page", String(page));
  if (after) query.set("notice", after.notice);
  const text = query.toString();
  return `/admin/concerns${text ? `?${text}` : ""}${after ? `#concern-${after.concernId}` : ""}` as Route;
}
