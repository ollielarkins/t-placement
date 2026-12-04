// Messages shown once after something on the team pages has been done (see FlashNotice in
// src/components/flash.tsx). The key travels in the address as ?notice=<key>.
export const TEAM_NOTICES: Record<string, string> = {
  "role-saved": "Their role has been saved.",
  "member-removed": "They have been removed from your organisation.",
  "invitation-cancelled": "The invitation has been cancelled. Its link no longer works.",
};
