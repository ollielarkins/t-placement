"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { isUuid } from "@/lib/documents/files";
import { userMessage } from "@/lib/errors";
import { formError, type FormState } from "@/lib/forms";
import { describe } from "@/lib/notifications/describe";
import { getNotification, getViewer, lookUp } from "@/lib/notifications/queries";
import { NOTHING_MARKED, NOTIFICATION_NOT_FOUND } from "@/lib/notifications/wording";
import { createClient } from "@/lib/supabase/server";

// Notifications are only ever marked as read, never as unread again: the database keeps
// one unread "new message" notification per person per thread and relies on that.

// Marks one notification as read and goes to the page it is about, or back to the list
// when it has none. The form carries the notification's id and nothing else: where it
// leads is worked out here, from the notification itself, as the person who owns it.
export async function readNotification(_state: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const id = formData.get("id");
  if (!isUuid(id)) return formError(NOTIFICATION_NOT_FOUND);

  // Somebody else's notification is not found, the same as one that does not exist.
  const supabase = await createClient();
  const notification = await getNotification(supabase, user.id, id);
  if (!notification) return formError(NOTIFICATION_NOT_FOUND);

  if (notification.read_at === null) {
    const marked = await supabase
      .from("notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("id", notification.id)
      .eq("user_id", user.id)
      .select("id");
    if (marked.error) return formError(userMessage(marked.error));
    if (marked.data.length === 0) return formError(NOTHING_MARKED);
    // The number of unread notifications is in the header of every page.
    revalidatePath("/", "layout");
  }

  const [viewer, known] = await Promise.all([getViewer(), lookUp(supabase, [notification.payload])]);
  redirect(describe(notification.kind, notification.payload, viewer, known).href ?? "/notifications");
}

// Marks as read everything the person had been sent when the page was made: every unread
// notification up to the newest one on the page, including older ones the page left out.
// One that arrives afterwards stays unread, because they have not seen it.
export async function markAllRead(_state: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const newest = formData.get("newest");
  if (!isUuid(newest)) return formError(NOTHING_MARKED);

  const supabase = await createClient();
  const upTo = await getNotification(supabase, user.id, newest);
  if (!upTo) return formError(NOTHING_MARKED);

  // The lookup above has shown these rows are the person's own, so no rows changed here
  // means there was nothing left unread, not that the database refused.
  const marked = await supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("user_id", user.id)
    .is("read_at", null)
    .lte("created_at", upTo.created_at);
  if (marked.error) return formError(userMessage(marked.error));

  revalidatePath("/", "layout");
  redirect("/notifications?notice=all-read");
}
