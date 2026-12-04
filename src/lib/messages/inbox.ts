import "server-only";
import { groupsOf } from "@/lib/applications/merge";
import { getStudents, studentOr } from "@/lib/applications/students";
import { getClient } from "@/lib/auth/session";
import { DataError, rowsOf } from "@/lib/errors";
import { getListingTitles } from "@/lib/listings/queries";
import { untilEmpty } from "@/lib/placements/every-row";
import { threadLink } from "./links";
import { authorName, deletedAuthorName, sideOf, type Participant } from "./names";
import { firstLine, mostRecent, type ThreadAbout } from "./words";

// The organisation's conversations for the messages page: every thread with at least one
// message on it, the most recently active first.
//
// The database keeps no "last message" beside a thread, and the API cannot sort threads by
// one. So the reading is done in two steps. First, every one of the organisation's
// applications and placements that has a message on its thread is read, with no more than
// when its latest message was sent. Those are put in order here and the most recent are
// kept. Then the latest messages of just those are read in full.
//
// Each question starts from rows that are the organisation's own by a column the database
// has an index for: placements by their employer, applications by their listing (see
// getListingTitles in src/lib/listings/queries.ts for why not the other way round). The
// work grows with the organisation's own applications and placements, not with everyone's.
//
// Nothing here marks anything as read.

// As many conversations as the page lists.
export const MOST_THREADS = 50;
// As many rows as the API hands back for one request, as it is set up.
const ROWS_A_REQUEST = 1000;
// thread_participants() is one call for each thread, so it is asked about a few only.
const MOST_LOOKUPS = 5;

// A thread with something on it: what it is about, whose it is, and its latest message.
type ActiveThread = {
  threadId: string;
  about: ThreadAbout;
  studentId: string;
  lastId: string;
  sentAt: string;
};

// No sender: the writer's account has been deleted since. The side they wrote from stays.
type LastMessage = ActiveThread & { senderId: string | null; senderSide: string | null; body: string };

type Reader = { id: string; name: string | null };

// The threads with messages on them among the applications to the organisation's listings.
async function applicationThreads(organisationId: string): Promise<ActiveThread[]> {
  const supabase = await getClient();
  const listings = await getListingTitles(organisationId);
  const titles = new Map(listings.map((listing) => [listing.id, listing.title]));

  const groups = await Promise.all(
    groupsOf(listings.map((listing) => listing.id)).map((listingIds) =>
      untilEmpty(async (lastId) => {
        let query = supabase
          .from("applications")
          .select("id, student_id, listing_id, thread:message_threads!inner(id, last:messages!inner(id, created_at))")
          .in("listing_id", listingIds);
        if (lastId !== null) query = query.gt("id", lastId);
        const { data, error } = await query
          .order("id")
          // Of each thread's messages, only the latest.
          .order("created_at", { ascending: false, referencedTable: "thread.last" })
          .order("id", { ascending: false, referencedTable: "thread.last" })
          .limit(1, { referencedTable: "thread.last" })
          .limit(ROWS_A_REQUEST);
        if (error) throw new DataError("Reading the applications that have messages", error);
        return data;
      }),
    ),
  );

  return groups.flat().flatMap((row) => {
    const [last] = row.thread.last;
    if (!last) return [];
    return {
      threadId: row.thread.id,
      about: { kind: "application" as const, id: row.id, title: titles.get(row.listing_id) ?? "" },
      studentId: row.student_id,
      lastId: last.id,
      sentAt: last.created_at,
    };
  });
}

// The threads with messages on them among the organisation's placements.
async function placementThreads(organisationId: string): Promise<ActiveThread[]> {
  const supabase = await getClient();
  const rows = await untilEmpty(async (lastId) => {
    let query = supabase
      .from("placements")
      .select("id, student_id, role_title, thread:message_threads!inner(id, last:messages!inner(id, created_at))")
      .eq("employer_id", organisationId);
    if (lastId !== null) query = query.gt("id", lastId);
    const { data, error } = await query
      .order("id")
      .order("created_at", { ascending: false, referencedTable: "thread.last" })
      .order("id", { ascending: false, referencedTable: "thread.last" })
      .limit(1, { referencedTable: "thread.last" })
      .limit(ROWS_A_REQUEST);
    if (error) throw new DataError("Reading the placements that have messages", error);
    return data;
  });

  return rows.flatMap((row) => {
    const [last] = row.thread.last;
    if (!last) return [];
    return {
      threadId: row.thread.id,
      about: { kind: "placement" as const, id: row.id, title: row.role_title },
      studentId: row.student_id,
      lastId: last.id,
      sentAt: last.created_at,
    };
  });
}

// The latest message of each of these threads, in full, in the order given.
async function lastMessagesOf(threads: ActiveThread[]): Promise<LastMessage[]> {
  if (threads.length === 0) return [];
  const supabase = await getClient();
  const messages = rowsOf(
    await supabase
      .from("messages")
      .select("id, body, sender_id, sender_side")
      .in(
        "id",
        threads.map((thread) => thread.lastId),
      ),
    "Reading the latest messages",
  );
  const byId = new Map(messages.map((message) => [message.id, message]));
  return threads.flatMap((thread) => {
    const message = byId.get(thread.lastId);
    return message
      ? [{ ...thread, senderId: message.sender_id, senderSide: message.sender_side, body: message.body }]
      : [];
  });
}

// Who wrote each of these messages, ready to show (see names.ts), by thread.
async function authorsOf(messages: LastMessage[], reader: Reader): Promise<Map<string, string>> {
  const supabase = await getClient();
  // One read names the students and the reader's colleagues: an employer can read those profiles.
  const others = [
    ...new Set(messages.map((message) => message.senderId).filter((id): id is string => id !== null && id !== reader.id)),
  ];
  const profiles =
    others.length > 0
      ? rowsOf(await supabase.from("profiles").select("id, full_name, role").in("id", others), "Reading who wrote the latest messages")
      : [];
  const people = new Map<string, Participant>(
    profiles.map((profile) => [profile.id, { full_name: profile.full_name, side: sideOf(profile.role) }]),
  );

  // College staff and T-Placement's own people write on threads too, and an employer
  // cannot read their profiles. thread_participants() names them, a thread at a time.
  const unnamed = messages.filter(
    (message) => message.senderId !== null && message.senderId !== reader.id && !people.has(message.senderId),
  );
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
      if (message.senderId === null) return [message.threadId, deletedAuthorName(message.senderSide)];
      const mine = message.senderId === reader.id;
      const writer = mine ? { full_name: reader.name, side: "employer" } : (people.get(message.senderId) ?? lookedUp.get(message.threadId));
      return [message.threadId, authorName(writer, mine)];
    }),
  );
}

// The conversations to list, and whether the organisation has more than these.
export async function listThreads(organisationId: string, reader: Reader) {
  const [applications, placements] = await Promise.all([applicationThreads(organisationId), placementThreads(organisationId)]);
  const { shown: recent, more } = mostRecent([...applications, ...placements], MOST_THREADS);
  const shown = await lastMessagesOf(recent);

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
