import "server-only";
import type { ReactNode } from "react";
import { AppFrame } from "@/components/app-frame";
import { getMembership, getProfile, requireUser } from "@/lib/auth/session";
import { navFor } from "@/lib/nav";
import { getUnreadCount } from "@/lib/notifications/unread";

// The frame for every signed-in page: it works out whose menu to show and how many unread
// notifications to count. Layouts use it; pages still call requireUser, requireEmployer or
// requireAdmin themselves, because a layout is not run again when someone moves between
// two pages that share it.
export async function SignedInFrame({ banner, children }: { banner?: ReactNode; children: ReactNode }) {
  const user = await requireUser();
  const [profile, membership, unread] = await Promise.all([getProfile(), getMembership(), getUnreadCount(user.id)]);
  const nav = navFor(profile?.role ?? null, membership?.organisation.type === "employer");
  return (
    <AppFrame nav={nav} email={user.email} unread={unread} banner={banner}>
      {children}
    </AppFrame>
  );
}
