"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { applicationLink } from "@/lib/applications/links";
import { requireEmployer } from "@/lib/auth/session";
import { userMessage } from "@/lib/errors";
import { formError, parseForm, type FormState } from "@/lib/forms";
import { isUuid } from "@/lib/listings/ids";
import { messageSchema, MESSAGES_A_MINUTE } from "@/lib/messages/form";
import { placementLink } from "@/lib/placements/links";
import { createClient } from "@/lib/supabase/server";

const NOT_FOUND = "We could not find that conversation.";

// Sends a message on the thread of an application or a placement. Used by the thread on
// both pages (src/components/pipeline/thread.tsx).
//
// The form says which thread (a hidden field) and what to say. Everything else, including
// where to go afterwards, is read from the database: the thread has to be about an
// application or a placement of the sender's own organisation.
export async function sendMessage(_state: FormState, formData: FormData): Promise<FormState> {
  const { user, organisation } = await requireEmployer();
  const threadId = formData.get("thread_id");
  if (!isUuid(threadId)) return formError(NOT_FOUND, formData);
  const parsed = parseForm(messageSchema, formData);
  if (parsed.state) return parsed.state;

  const supabase = await createClient();
  const found = await supabase
    .from("message_threads")
    .select("id, application:applications(id, listing:listings(employer_id)), placement:placements(id, employer_id)")
    .eq("id", threadId)
    .maybeSingle();
  if (found.error) return formError(userMessage(found.error), formData);
  const thread = found.data;
  // Where the thread is shown, which is also the check that it is ours.
  const after = { notice: "message-sent", fragment: "new-message" };
  const backTo =
    thread?.application?.listing?.employer_id === organisation.id
      ? applicationLink(thread.application.id, after)
      : thread?.placement?.employer_id === organisation.id
        ? placementLink(thread.placement.id, after)
        : null;
  if (!thread || !backTo) return formError(NOT_FOUND, formData);

  const recent = await supabase
    .from("messages")
    .select("id", { count: "exact", head: true })
    .eq("sender_id", user.id)
    .gte("created_at", new Date(Date.now() - 60_000).toISOString());
  if (recent.error) return formError(userMessage(recent.error), formData);
  if ((recent.count ?? 0) >= MESSAGES_A_MINUTE) {
    return formError("You have sent a lot of messages in the last minute. Wait a minute, then send this one.", formData);
  }

  // Whether this thread can still be written to is for the database to say. If it refuses,
  // its answer is shown and what was typed is kept.
  const sent = await supabase.from("messages").insert({ thread_id: thread.id, body: parsed.data.body });
  if (sent.error) return formError(userMessage(sent.error), formData);

  // Someone who answers a thread has plainly seen it, so their own "new message"
  // notification for it is marked as read. This happens only here, when a form is sent,
  // and never because a page was looked at. If it fails the message has still been sent.
  const marked = await supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("user_id", user.id)
    .eq("kind", "message_received")
    .is("read_at", null)
    .eq("payload->>thread_id", thread.id)
    .select("id");
  if (marked.error) {
    console.error("Could not mark a message notification as read", { code: marked.error.code, message: marked.error.message });
  }

  // The count of unread notifications is in the header of every page.
  revalidatePath("/", "layout");
  redirect(backTo);
}
