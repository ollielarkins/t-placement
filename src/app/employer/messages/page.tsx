import type { Metadata } from "next";
import { EmptyState, PageHeader, Table, Td, TextLink } from "@/components/ui/display";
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
          <Table caption="Conversations" head={["Student", "About", "Last message"]}>
            {threads.map((thread) => (
              <tr key={thread.id}>
                <Td>
                  <TextLink href={thread.href}>
                    {thread.student.name}
                    {/* A student can have two conversations: one about their application, one about their placement. */}
                    <span className="sr-only"> ({aboutThread(thread.about)})</span>
                  </TextLink>
                </Td>
                <Td className="break-words">{aboutThread(thread.about)}</Td>
                <Td>
                  <p>
                    <span className="font-semibold text-navy">{thread.last.author}</span>
                    <span className="text-muted">
                      {" "}
                      on <time dateTime={thread.last.sentAt}>{formatDateTime(thread.last.sentAt)}</time>
                    </span>
                  </p>
                  <p className="mt-1 max-w-prose break-words">
                    {thread.last.firstLine === "" ? <span className="text-muted">No words in this message</span> : thread.last.firstLine}
                  </p>
                </Td>
              </tr>
            ))}
          </Table>
        </>
      )}
    </>
  );
}
