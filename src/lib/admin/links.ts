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

export function checkDocumentHref(organisationId: string, documentId: string): Route {
  return `/admin/employers/${organisationId}/documents/${documentId}/check` as Route;
}

export function concernsHref(page = 1): Route {
  return (page > 1 ? `/admin/concerns?page=${page}` : "/admin/concerns") as Route;
}
