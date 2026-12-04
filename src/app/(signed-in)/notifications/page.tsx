import type { Metadata } from "next";
import { FlashNotice } from "@/components/flash";
import { Button, ButtonLink } from "@/components/ui/button";
import { Badge, EmptyState, PageHeader } from "@/components/ui/display";
import { ActionForm, SubmitButton } from "@/components/ui/form";
import { getClient, requireUser } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/format";
import { describe } from "@/lib/notifications/describe";
import { getViewer, listNotifications, lookUp, NOTIFICATIONS_LIMIT } from "@/lib/notifications/queries";
import { getUnreadCount } from "@/lib/notifications/unread";
import { NOTIFICATION_NOTICES, unreadSummary } from "@/lib/notifications/wording";
import { markAllRead, readNotification } from "./actions";

export const metadata: Metadata = { title: "Notifications" };

// What has happened that the person should know about, newest first. Each notification is
// one sentence. One that is about something with a page of its own has a button that goes
// there; pressing it also marks the notification as read, which is why it is a form and
// not a link. Looking at this page marks nothing.
export default async function NotificationsPage({ searchParams }: PageProps<"/notifications">) {
  const user = await requireUser();
  const [{ notice }, supabase] = await Promise.all([searchParams, getClient()]);
  const [{ notifications, more }, viewer, unread] = await Promise.all([
    listNotifications(supabase, user.id),
    getViewer(),
    // Every unread notification, including any older than the ones listed. The same
    // number is in the header.
    getUnreadCount(user.id),
  ]);
  const known = await lookUp(
    supabase,
    notifications.map((notification) => notification.payload),
  );
  const newest = notifications[0];

  return (
    <>
      <FlashNotice notice={notice} messages={NOTIFICATION_NOTICES} />
      <PageHeader
        title="Notifications"
        lead={newest ? unreadSummary(unread) : undefined}
        actions={
          newest && unread > 0 ? (
            <ActionForm action={markAllRead}>
              <input type="hidden" name="newest" value={newest.id} />
              <SubmitButton variant="secondary" pendingLabel="Marking as read">
                Mark all as read
              </SubmitButton>
            </ActionForm>
          ) : undefined
        }
      />
      {newest ? (
        <>
          <ul aria-label="Your notifications, newest first" className="divide-y divide-line rounded-lg border border-line bg-white">
            {notifications.map((notification) => {
              const { text, href, linkText } = describe(notification.kind, notification.payload, viewer, known);
              const isUnread = notification.read_at === null;
              const sentenceId = `notification-${notification.id}`;
              return (
                <li key={notification.id} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 px-4 py-4">
                  <div className="min-w-0 flex-1 basis-64">
                    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
                      {isUnread ? <Badge tone="info">Unread</Badge> : null}
                      <time dateTime={notification.created_at}>{formatDateTime(notification.created_at)}</time>
                    </p>
                    <p id={sentenceId} className={`mt-1 wrap-anywhere ${isUnread ? "font-semibold text-navy" : ""}`}>
                      {text}
                    </p>
                  </div>
                  {isUnread ? (
                    <ActionForm action={readNotification}>
                      <input type="hidden" name="id" value={notification.id} />
                      <Button type="submit" variant="secondary" aria-describedby={sentenceId}>
                        {linkText ?? "Mark as read"}
                      </Button>
                    </ActionForm>
                  ) : href && linkText ? (
                    <ButtonLink href={href} variant="secondary" aria-describedby={sentenceId}>
                      {linkText}
                    </ButtonLink>
                  ) : null}
                </li>
              );
            })}
          </ul>
          {more ? (
            <p className="mt-4 text-sm text-muted">Only your {NOTIFICATIONS_LIMIT} newest notifications are shown.</p>
          ) : null}
        </>
      ) : (
        <EmptyState title="You have no notifications" />
      )}
    </>
  );
}
