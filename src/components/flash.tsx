import { Notice } from "@/components/ui/display";

// After a form is saved the person is sent to another page with ?notice=<key> in the
// address. Only messages listed in code can be shown, so the address cannot be used to
// put other words on the page.
//
// The messages below belong to pages every account uses. A section of the site passes its
// own list as `messages` (src/lib/admin/notices.ts is one).
const COMMON_MESSAGES: Record<string, string> = {
  "signed-out": "You have signed out.",
  "password-saved": "Your password has been saved.",
  "account-ready": "Your account is ready.",
  "organisation-created": "Your organisation has been set up. Next, finish the checks so you can publish listings.",
  "organisation-joined": "You have joined this organisation.",
  "organisation-left": "You have left your organisation. Your account is still open.",
  "organisation-saved": "Your organisation's details have been saved.",
  "details-saved": "Your details have been saved.",
};

type FlashNoticeProps = {
  // The value of ?notice= from the page's searchParams.
  notice: string | string[] | undefined;
  // Messages for this section of the site, by key.
  messages?: Record<string, string>;
};

export function FlashNotice({ notice, messages }: FlashNoticeProps) {
  if (typeof notice !== "string") return null;
  const message = (messages && Object.hasOwn(messages, notice) ? messages[notice] : undefined) ??
    (Object.hasOwn(COMMON_MESSAGES, notice) ? COMMON_MESSAGES[notice] : undefined);
  if (!message) return null;
  return (
    <div className="mb-6">
      <Notice tone="success" title={message} />
    </div>
  );
}
