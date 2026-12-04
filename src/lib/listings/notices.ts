// What the listing pages say after a form has been saved. An action sends the person on
// to a page with ?notice=<key>, and FlashNotice shows the message for that key. Only the
// messages listed here can be shown, so the address cannot put other words on the page.
export const LISTING_NOTICES: Record<string, string> = {
  "listing-created": "Your listing has been saved as a draft.",
  "listing-saved": "Your changes have been saved.",
  "listing-published": "Your listing is live. Students can now apply.",
  "listing-paused": "Your listing is paused. Nobody can apply until you publish it again.",
  "listing-closed": "Your listing is closed. Nobody else can apply.",
  "listing-deleted": "The draft has been deleted.",
};
