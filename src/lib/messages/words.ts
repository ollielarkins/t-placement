import type { ApplicationStatus } from "@/lib/applications/filters";
import type { VerificationStatus } from "@/lib/auth/session";
import { instantOf } from "@/lib/applications/merge";
import type { PlacementStatus } from "@/lib/placements/filters";

// Wording for a conversation, and wording and sorting for the list of conversations on
// the messages page. Nothing here reads the database, so all of it is unit-tested.

// Once an application or a placement is over, nobody at the employer, the student or the
// college can add to its conversation: the database refuses, so that nobody goes on writing
// to a student who was turned down, who withdrew, or whose placement did not go ahead or
// ended early. This is why, in a sentence for the employer, or null while the conversation is
// still open. The placement counts first: an application whose placement is over is closed
// too. Everyone who could read the conversation still can.
export function whyClosed(application: ApplicationStatus | null, placement: PlacementStatus | null = null): string | null {
  switch (placement) {
    case "rejected":
      return "The student's college did not approve this placement, so no more messages can be sent.";
    case "cancelled":
      return "The student cancelled this placement before their college approved it, so no more messages can be sent.";
    case "ended_early":
      return "This placement ended early, so no more messages can be sent.";
  }
  switch (application) {
    case "rejected":
      return "You told the student this application was not successful, so no more messages can be sent.";
    case "withdrawn":
      return "The student withdrew this application, so no more messages can be sent.";
    default:
      return null;
  }
}

// Why the employer cannot write in a conversation, or null when they can: it is closed for
// good, their organisation is not verified, or the student's college has not confirmed the
// student yet. The database refuses a message in each case; the page leaves out the box
// and says this instead.
export type CannotWrite = { title: string; lines: string[] };

export function cannotWrite(conversation: {
  application: ApplicationStatus | null;
  placement: PlacementStatus | null;
  organisation: VerificationStatus;
  studentConfirmed: boolean;
}): CannotWrite | null {
  const closed = whyClosed(conversation.application, conversation.placement);
  if (closed) {
    return {
      title: "This conversation is closed",
      lines: conversation.studentConfirmed ? [closed, "The student's college can still read it."] : [closed],
    };
  }
  if (conversation.organisation !== "verified") {
    return {
      title: "You cannot send messages at the moment",
      lines: ["Your organisation cannot send messages while it is not verified."],
    };
  }
  if (!conversation.studentConfirmed) {
    return {
      title: "This conversation is on hold",
      lines: ["You can write here once the student's college has confirmed them."],
    };
  }
  return null;
}

// What a conversation is about. Every application has one thread and every placement has
// another; `title` is the listing's title or the placement's role.
export type ThreadAbout = { kind: "application" | "placement"; id: string; title: string };

// "Application: Electrical engineering placement" or "Placement: Workshop assistant".
export function aboutThread(about: Pick<ThreadAbout, "kind" | "title">): string {
  return `${about.kind === "application" ? "Application" : "Placement"}: ${about.title}`;
}

// As much of a message as the list shows.
export const FIRST_LINE_MAX = 120;

// The first line of a message that has anything on it, with runs of spaces closed up. It
// ends in "…" when the message goes on: the line was cut short, or more lines follow.
// A message with no words in it at all gives "".
export function firstLine(body: string, max: number = FIRST_LINE_MAX): string {
  const lines = body
    .split(/\r\n|\r|\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line !== "");
  const [first] = lines;
  if (first === undefined) return "";
  // Counted in whole characters, so that an emoji or an accented letter is never cut in half.
  const letters = Array.from(first);
  if (letters.length <= max) return lines.length > 1 ? `${first} …` : first;
  const cut = letters.slice(0, max).join("");
  // Back to the end of the last whole word, unless that would lose most of the line.
  const space = cut.lastIndexOf(" ");
  return `${(space >= max / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

// The `most` most recently active of these threads, newest first, and whether there are
// more than that. Threads whose latest messages were sent at the same moment come in a
// settled order, so that the list does not shuffle between two visits.
export function mostRecent<Thread extends { threadId: string; sentAt: string }>(
  threads: readonly Thread[],
  most: number,
): { shown: Thread[]; more: boolean } {
  const newestFirst = [...threads].sort((a, b) => {
    const [aMs, aMicro] = instantOf(a.sentAt);
    const [bMs, bMicro] = instantOf(b.sentAt);
    return bMs - aMs || bMicro - aMicro || (a.threadId < b.threadId ? -1 : a.threadId > b.threadId ? 1 : 0);
  });
  return { shown: newestFirst.slice(0, most), more: newestFirst.length > most };
}
