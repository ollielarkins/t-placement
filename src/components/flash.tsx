import { Notice } from "@/components/ui/display";

// After a form is saved the person is sent to another page with ?notice=<key> in the
// address. Only the messages listed here can be shown, so the address cannot be used to
// put other words on the page.
const MESSAGES: Record<string, string> = {
  "signed-out": "You have signed out.",
  "password-saved": "Your password has been saved.",
  "account-ready": "Your account is ready.",
  "organisation-created": "Your organisation has been set up. Next, finish the checks so you can publish placements.",
  "organisation-saved": "Your organisation's details have been saved.",
  "details-saved": "Your details have been saved.",
};

export function FlashNotice({ notice }: { notice: string | string[] | undefined }) {
  const message = typeof notice === "string" ? MESSAGES[notice] : undefined;
  if (!message) return null;
  return (
    <div className="mb-6">
      <Notice tone="success" title={message} />
    </div>
  );
}

export type NoticeKey = keyof typeof MESSAGES;
