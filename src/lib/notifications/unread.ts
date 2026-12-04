import "server-only";
import { cache } from "react";
import { getClient } from "@/lib/auth/session";

// How many notifications the person has not read yet, for the number in the page header.
// If the count cannot be read the header shows none: a failed count should not take every
// page down with it.
export const getUnreadCount = cache(async (userId: string): Promise<number> => {
  const supabase = await getClient();
  const { count, error } = await supabase
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .is("read_at", null);
  if (error) {
    console.error("Could not count unread notifications", { code: error.code, message: error.message });
    return 0;
  }
  return count ?? 0;
});
