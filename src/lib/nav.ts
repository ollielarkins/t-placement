import type { NavItem } from "@/components/app-frame";
import type { UserRole } from "@/lib/auth/session";

// The main menu for each kind of account. A menu entry needs a page behind it: with typed
// routes, a link to a page that does not exist fails the type check.

export const EMPLOYER_NAV: NavItem[] = [
  { href: "/employer", label: "Dashboard", exact: true },
  { href: "/employer/listings", label: "Listings" },
  { href: "/employer/applications", label: "Applications" },
  { href: "/employer/placements", label: "Placements" },
  { href: "/employer/messages", label: "Messages" },
  { href: "/employer/team", label: "Team" },
  { href: "/employer/organisation", label: "Organisation" },
];

export const ADMIN_NAV: NavItem[] = [
  { href: "/admin", label: "Employer checks", exact: true },
  { href: "/admin/concerns", label: "Concerns" },
];

// Someone with no organisation yet, and the roles whose screens are not built, get no menu.
export function navFor(role: UserRole | null, hasEmployerOrganisation: boolean): NavItem[] {
  if (role === "admin") return ADMIN_NAV;
  if (role === "employer" && hasEmployerOrganisation) return EMPLOYER_NAV;
  return [];
}
