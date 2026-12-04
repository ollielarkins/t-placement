import type { Route } from "next";
import { sendMessage } from "@/app/employer/messages/actions";
import { HiddenFields } from "@/components/pipeline/action-button";
import { Card, Notice, TextLink } from "@/components/ui/display";
import { ActionForm, SubmitButton, TextAreaField } from "@/components/ui/form";
import { formatDateTime } from "@/lib/format";
import type { ThreadView } from "@/lib/messages/thread";
import type { CannotWrite } from "@/lib/messages/words";

type ThreadProps = {
  // From getThread() in src/lib/messages/thread.ts.
  thread: ThreadView;
  // Who the conversation is with, for the heading.
  studentName: string;
  // This page's address with every message shown, for when only the latest are.
  allHref: Route;
  // True on the page shown straight after the person sent a message.
  justSent?: boolean;
  // Why the employer cannot add to this conversation, when that is so (cannotWrite() in
  // src/lib/messages/words.ts). The messages stay; the box to send another is left out.
  stopped?: CannotWrite | null;
};

// The messages about one application or one placement, oldest first, with a box to send
// another. Used on the application page and the placement page.
//
// Two places on it can be linked to: #messages (the heading) and #new-message (the box,
// where the page lands after a message is sent).
export function Thread({ thread, studentName, allHref, justSent = false, stopped = null }: ThreadProps) {
  const earlier = thread.total - thread.messages.length;
  return (
    <Card>
      <h2 id="messages" className="scroll-mt-6 text-lg font-semibold">
        Messages with {studentName}
      </h2>

      {thread.total === 0 ? (
        <p className="mt-3 text-sm text-muted">No messages yet.</p>
      ) : (
        <>
          {earlier > 0 ? (
            <p className="mt-3 text-sm">
              Showing the latest {thread.messages.length} of {thread.total} messages.{" "}
              <TextLink href={allHref}>Show earlier messages</TextLink>
            </p>
          ) : null}
          <ol className="mt-4 space-y-3">
            {thread.messages.map((message) => (
              <li
                key={message.id}
                className={`rounded-md border px-4 py-3 ${message.mine ? "border-teal-dark bg-teal-tint" : "border-line bg-offwhite"}`}
              >
                <p className="text-sm">
                  <span className="font-semibold text-navy">{message.author}</span>
                  <span className="text-muted">
                    {" "}
                    on <time dateTime={message.sentAt}>{formatDateTime(message.sentAt)}</time>
                  </span>
                </p>
                <p className="mt-1 whitespace-pre-wrap break-words text-base">{message.body}</p>
              </li>
            ))}
          </ol>
        </>
      )}

      <div id="new-message" className="mt-6 scroll-mt-40 space-y-4 border-t border-line pt-6">
        {justSent ? <Notice tone="success" title="Your message has been sent." /> : null}
        {stopped ? (
          <Notice title={stopped.title}>
            {stopped.lines.map((line, index) => (
              <p key={line} className={index > 0 ? "mt-1" : undefined}>
                {line}
              </p>
            ))}
          </Notice>
        ) : (
          <>
            <Notice title="Keep contact on T-Placement">
              <p>The student&apos;s college can read these messages.</p>
              <p className="mt-1">Do not ask for a phone number, a personal email address or social media.</p>
            </Notice>
            {/* A new key once a message has been added, so the box starts empty again. */}
            <ActionForm key={`${thread.id}:${thread.total}`} action={sendMessage} className="space-y-4">
              <HiddenFields fields={{ thread_id: thread.id }} />
              <TextAreaField name="body" label="Your message" rows={4} />
              <SubmitButton pendingLabel="Sending">Send message</SubmitButton>
            </ActionForm>
          </>
        )}
      </div>
    </Card>
  );
}
