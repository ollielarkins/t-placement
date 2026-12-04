// Messages shown once after an admin has done something (see FlashNotice in
// src/components/flash.tsx). The key travels in the address as ?notice=<key>.
export const ADMIN_NOTICES: Record<string, string> = {
  "document-checked": "The document has been marked as checked. Everyone in the organisation has been sent a notification.",
  "employer-verified":
    "This employer is now verified and can publish listings. Everyone in the organisation has been sent a notification.",
  "employer-rejected":
    "This employer has been rejected. Everyone in the organisation has been sent a notification and can read your reason.",
  "employer-suspended":
    "This employer has been suspended. Everyone in the organisation has been sent a notification and can read your reason.",
  "listing-paused":
    "The listing is paused. Only T-Placement can make it live again. Everyone in the organisation has been sent a notification.",
  "listing-live": "The listing is live again. Everyone in the organisation has been sent a notification.",
  "member-made-admin": "That person is now an admin of this organisation, and can invite people and change roles.",
  "concern-investigating": "The concern is marked as being looked into by you.",
  "concern-closed": "The concern has been closed.",
  "concern-open": "The concern is open again.",
};
