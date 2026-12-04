import "server-only";
import { getClient } from "@/lib/auth/session";
import { DataError, rowsOf } from "@/lib/errors";
import { authorName, deletedAuthorName } from "./names";

// How many messages a thread shows to begin with, and how many when asked for all of them.
export const LATEST_MESSAGES = 50;
export const MOST_MESSAGES = 500;

export type ThreadMessage = {
  id: string;
  body: string;
  sentAt: string;
  // Who wrote it, ready to show: "Alex Student, student" (see names.ts).
  author: string;
  // Written by the person reading.
  mine: boolean;
};

export type ThreadView = {
  id: string;
  // Oldest first. The latest LATEST_MESSAGES, or up to MOST_MESSAGES when all were asked for.
  messages: ThreadMessage[];
  // How many messages the thread has altogether.
  total: number;
};

// A thread as one person reads it. Row-level security decides whether they may: a thread
// they cannot read comes back empty. Callers find the thread from an application or a
// placement they have already checked, never from an id in the address.
export async function getThread(threadId: string, readerId: string, options: { all?: boolean } = {}): Promise<ThreadView> {
  const supabase = await getClient();
  const limit = options.all ? MOST_MESSAGES : LATEST_MESSAGES;
  const [latest, participants] = await Promise.all([
    supabase
      .from("messages")
      .select("id, body, created_at, sender_id, sender_side", { count: "exact" })
      .eq("thread_id", threadId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(0, limit - 1),
    // Names come from here, not from profiles: an employer cannot read the profiles of
    // college staff or T-Placement's own people, and they write on threads too.
    supabase.rpc("thread_participants", { p_thread_id: threadId }),
  ]);
  if (latest.error) throw new DataError("Reading messages", latest.error);
  const people = new Map(rowsOf(participants, "Reading who wrote on a thread").map((person) => [person.user_id, person]));

  const messages = (latest.data ?? []).reverse().map((message) => {
    // The writer's account may have been deleted since: the message stays, with its side.
    const mine = message.sender_id !== null && message.sender_id === readerId;
    return {
      id: message.id,
      body: message.body,
      sentAt: message.created_at,
      author:
        message.sender_id === null ? deletedAuthorName(message.sender_side) : authorName(people.get(message.sender_id), mine),
      mine,
    };
  });
  return { id: threadId, messages, total: latest.count ?? messages.length };
}
