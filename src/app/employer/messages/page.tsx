import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState, PageHeader, TextLink } from "@/components/ui/display";
import { applicationsLink } from "@/lib/applications/links";
import { requireEmployer } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/format";
import { listThreads } from "@/lib/messages/inbox";
import { aboutThread } from "@/lib/messages/words";
import { placementsLink } from "@/lib/placements/links";

export const metadata: Metadata = { title: "Messages" };

// Every conversation the organisation has with a student, the most recently active first.
// Each one is read and answered on its application's page or its placement's page: this
// page only points the way, and opening it marks nothing as read.
export default async function MessagesPage() {
  const { user, profile, organisation } = await requireEmployer();
  const { threads, more } = await listThreads(organisation.id, { id: user.id, name: profile.full_name });

  return (
    <>
      <PageHeader title="Messages" lead="Your organisation's conversations with students, the most recent first." />
      {threads.length === 0 ? (
        <EmptyState title="No messages yet">
          <p>
            A conversation appears here once someone has sent a message. You can write to a student from their application
            or from their placement.
          </p>
          <p className="mt-4 flex flex-wrap justify-center gap-x-6 gap-y-2">
            <TextLink href={applicationsLink()}>See your applications</TextLink>
            <TextLink href={placementsLink()}>See your placements</TextLink>
          </p>
        </EmptyState>
      ) : (
        <>
          {more ? (
            <p className="mb-4 text-sm">
              Showing the {threads.length} conversations with the most recent messages. An older conversation can be opened
              from its application or its placement.
            </p>
          ) : null}
          {/* A list, not a table: on a phone each conversation stacks, and the words of the
              last message keep the width of the screen. */}
          <ul role="list" aria-label="Conversations" className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-white">
            {threads.map((thread) => (
              <li key={thread.id} className="px-4 py-4 text-sm sm:grid sm:grid-cols-3 sm:gap-6 sm:px-6">
                {/* One link for the student and what the conversation is about: a student can
                    have two conversations, one about their application and one about their
                    placement, and the link has to say which. */}
                <p>
                  <Link href={thread.href} className="group block">
                    <span className="font-semibold text-teal-dark underline underline-offset-4 group-hover:text-navy">
                      {thread.student.name}
                    </span>
                    <span className="mt-1 block break-words text-charcoal">{aboutThread(thread.about)}</span>
                  </Link>
                </p>
                <div className="mt-3 sm:col-span-2 sm:mt-0">
                  <p>
                    <span className="font-semibold text-navy">{thread.last.author}</span>
                    <span className="text-muted">
                      {" "}
                      on <time dateTime={thread.last.sentAt}>{formatDateTime(thread.last.sentAt)}</time>
                    </span>
                  </p>
                  <p className="mt-1 break-words">
                    {thread.last.firstLine === "" ? <span className="text-muted">No words in this message</span> : thread.last.firstLine}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
