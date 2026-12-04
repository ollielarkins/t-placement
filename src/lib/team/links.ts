import type { Route } from "next";

// Addresses of the team pages. Built in one place so pages, forms and redirects agree, and
// typed as routes because they are put together from parts.

type TeamQuery = {
  page?: number;
  // A message to show once (see TEAM_NOTICES).
  notice?: string;
  // The invitation that has just been made, so the page can show its link.
  invited?: string;
};

export function teamHref({ page = 1, notice, invited }: TeamQuery = {}): Route {
  const query = new URLSearchParams();
  if (page > 1) query.set("page", String(page));
  if (notice) query.set("notice", notice);
  if (invited) query.set("invited", invited);
  const text = query.toString();
  return (text ? `/employer/team?${text}` : "/employer/team") as Route;
}

export function changeRoleHref(userId: string): Route {
  return `/employer/team/members/${userId}/role` as Route;
}

export function removeMemberHref(userId: string): Route {
  return `/employer/team/members/${userId}/remove` as Route;
}

export function cancelInvitationHref(invitationId: string): Route {
  return `/employer/team/invitations/${invitationId}/cancel` as Route;
}

// Where a person confirms that they are leaving their own organisation.
export function leaveOrganisationHref(): Route {
  return "/employer/team/leave" as Route;
}
