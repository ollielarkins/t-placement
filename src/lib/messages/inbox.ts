import "server-only";
import { getStudents, studentOr } from "@/lib/applications/students";
import { getClient } from "@/lib/auth/session";
import { rowsOf } from "@/lib/errors";
import { threadLink } from "./links";
import { authorName, sideOf, type Participant } from "./names";
import { firstLine, newestOf, type Latest, type ThreadAbout } from "./words";

// The organisation's conversations for the messages page: every thread with at least one
// message on it, the most recently active first.
//
// The database keeps no "last message" beside a thread, and the API cannot work one out.
// So the latest messages are read, newest first: the first one met on each thread is that
// thread's last message, and the order they are met in is the order of the list.
//
// Row-level security already limits an employer to its own threads. The organisation is
// named in every query all the same (see src/lib/applications/queries.ts), which also lets
// the database start from the organisation's own listings and placements.
//
// Nothing here marks anything as read.

// As many conversations as the page lists.
export const MOST_THREADS = 50;
// Messages read at a time.
const BATCH = 100;
// How many times to read before settling for what has been found. Each read leaves out the
// threads already found, so a few long conversations cannot use them all up.
const MOST_READS = 5;
// thread_participants() is one call for each thread, so it is asked about a few only.
const MOST_LOOKUPS = 5;

type LastMessage = {
  threadId: string;
  about: ThreadAbout;
  studentId: string;
  senderId: string;
  body: string;
  sentAt: string;
};

type Reader = { id: string; name: string | null };

// The last message of each of the most recently active threads that `read` can reach:
// `want` of them, unless there are fewer.
async function lastMessages(want: number, read: (leaveOut: string[]) => Promise<LastMessage[]>): Promise<Latest<LastMessage>> {
  const found = new Map<string, LastMessage>();
  for (let reads = 0; reads < MOST_READS; reads += 1) {
    const batch = await read([...found.keys()]);
    // Newest first, so the first message met on a thread is its last.
    for (const message of batch) {
      if (!found.has(message.threadId)) found.set(message.threadId, message);
    }
    if (batch.length < BATCH) return { found: [...found.values()], cut: false };
    if (found.size >= want) break;
  }
  return { found: [...found.values()], cut: true };
}

// The newest messages on the threads of applications to the organisation's listings.
async function aboutApplications(organisationId: string, leaveOut: string[]): Promise<LastMessage[]> {
  const supabase = await getClient();
  let query = supabase
    .from("messages")
    .select(
      "id, body, created_at, sender_id, thread:message_threads!inner(id, application:applications!inner(id, student_id, listing:listings!inner(title, employer_id)))",
    )
    .eq("thread.application.listing.employer_id", organisationId);
  if (leaveOut.length > 0) query = query.not("thread_id", "in", `(${leaveOut.join(",")})`);
  const rows = rowsOf(
    await query.order("created_at", { ascending: false }).order("id", { ascending: false }).range(0, BATCH - 1),
    "Reading the latest messages about applications",
  );
  return rows
    .filter((row) => row.thread.application.listing.employer_id === organisationId)
    .map((row) => ({
      threadId: row.thread.id,
      about: { kind: "application", id: row.thread.application.id, title: row.thread.application.listing.title },
      studentId: row.thread.application.student_id,
      senderId: row.sender_id,
      body: row.body,
      sentAt: row.created_at,
    }));
}

// The newest messages on the threads of the organisation's placements.
async function aboutPlacements(organisationId: string, leaveOut: string[]): Promise<LastMessage[]> {
  const supabase = await getClient();
  let query = supabase
    .from("messages")
    .select(
      "id, body, created_at, sender_id, thread:message_threads!inner(id, placement:placements!inner(id, student_id, role_title, employer_id))",
    )
    .eq("thread.placement.employer_id", organisationId);
  if (leaveOut.length > 0) query = query.not("thread_id", "in", `(${leaveOut.join(",")})`);
  const rows = rowsOf(
    await query.order("created_at", { ascending: false }).order("id", { ascending: false }).range(0, BATCH - 1),
    "Reading the latest messages about placements",
  );
  return rows
    .filter((row) => row.thread.placement.employer_id === organisationId)
    .map((row) => ({
      threadId: row.thread.id,
      about: { kind: "placement", id: row.thread.placement.id, title: row.thread.placement.role_title },
      studentId: row.thread.placement.student_id,
      senderId: row.sender_id,
      body: row.body,
      sentAt: row.created_at,
    }));
}

// Who wrote each of these messages, ready to show (see names.ts), by thread.
async function authorsOf(messages: LastMessage[], reader: Reader): Promise<Map<string, string>> {
  const supabase = await getClient();
  // One read names the students and the reader's colleagues: an employer can read those profiles.
  const others = [...new Set(messages.map((message) => message.senderId).filter((id) => id !== reader.id))];
  const profiles =
    others.length > 0
      ? rowsOf(await supabase.from("profiles").select("id, full_name, role").in("id", others), "Reading who wrote the latest messages")
      : [];
  const people = new Map<string, Participant>(
    profiles.map((profile) => [profile.id, { full_name: profile.full_name, side: sideOf(profile.role) }]),
  );

  // College staff and T-Placement's own people write on threads too, and an employer
  // cannot read their profiles. thread_participants() names them, a thread at a time.
  const unnamed = messages.filter((message) => message.senderId !== reader.id && !people.has(message.senderId));
  const lookedUp = new Map(
    await Promise.all(
      unnamed.slice(0, MOST_LOOKUPS).map(async (message) => {
        const participants = rowsOf(
          await supabase.rpc("thread_participants", { p_thread_id: message.threadId }),
          "Reading who wrote on a thread",
        );
        return [message.threadId, participants.find((person) => person.user_id === message.senderId)] as const;
      }),
    ),
  );

  return new Map(
    messages.map((message) => {
      const mine = message.senderId === reader.id;
      const writer = mine ? { full_name: reader.name, side: "employer" } : (people.get(message.senderId) ?? lookedUp.get(message.threadId));
      return [message.threadId, authorName(writer, mine)];
    }),
  );
}

// The conversations to list, and whether there are (or may be) more than these.
export async function listThreads(organisationId: string, reader: Reader) {
  // One more than is shown, to know whether to say that these are not all of them.
  const want = MOST_THREADS + 1;
  const searches = await Promise.all([
    lastMessages(want, (leaveOut) => aboutApplications(organisationId, leaveOut)),
    lastMessages(want, (leaveOut) => aboutPlacements(organisationId, leaveOut)),
  ]);
  const { shown, more } = newestOf(searches, MOST_THREADS);

  const [students, authors] = await Promise.all([getStudents(shown.map((message) => message.studentId)), authorsOf(shown, reader)]);
  const threads = shown.map((message) => ({
    id: message.threadId,
    about: message.about,
    href: threadLink(message.about),
    student: studentOr(students, message.studentId),
    last: {
      author: authors.get(message.threadId) ?? authorName(undefined, false),
      sentAt: message.sentAt,
      firstLine: firstLine(message.body),
    },
  }));
  return { threads, more };
}

export type ThreadSummary = Awaited<ReturnType<typeof listThreads>>["threads"][number];
