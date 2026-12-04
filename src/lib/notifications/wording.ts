// The words around the list of notifications: how many are unread, the message after
// marking them read, and what an action says when it cannot do what was asked.

// The line under the page's title.
export function unreadSummary(unread: number): string {
  if (unread <= 0) return "You have no unread notifications.";
  return unread === 1 ? "You have 1 unread notification." : `You have ${unread} unread notifications.`;
}

// Messages shown once after something on the page has been done (see FlashNotice in
// src/components/flash.tsx). The key travels in the address as ?notice=<key>.
export const NOTIFICATION_NOTICES: Record<string, string> = {
  "all-read": "Your notifications have been marked as read.",
};

export const NOTIFICATION_NOT_FOUND = "That notification could not be found. Go back to your notifications and try again.";
export const NOTHING_MARKED = "Nothing was marked as read. Go back to your notifications and try again.";
