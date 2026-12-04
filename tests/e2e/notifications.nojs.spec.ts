import { expect, test, type Page } from "@playwright/test";
import { createAccount, signIn } from "./support/people";
import { addNotifications, alertSaying, inboxOf, statusSaying, unreadCountOf } from "./support/trust";
import { createPlatformAdmin, createVerifiedEmployer } from "./support/world";

// The notifications page with JavaScript switched off (see playwright.config.ts): opening
// a notification, marking one as read and marking them all have to work as plain web forms.

const NOTIFICATIONS = "/notifications";

const heading = (page: Page) => page.getByRole("heading", { name: "Notifications", level: 1 });
const rows = (page: Page) => page.getByRole("list", { name: "Your notifications, newest first" }).getByRole("listitem");
const sentences = (page: Page) => rows(page).locator("p[id]");
const rowSaying = (page: Page, text: string) => rows(page).filter({ hasText: text });
const unreadMarks = (page: Page) => rows(page).getByText("Unread", { exact: true });
const inHeader = (page: Page) => page.getByRole("banner").getByRole("link", { name: /^Notifications/ });

test("opening a notification, marking one as read and marking all as read with no JavaScript", async ({ page }) => {
  const admin = await createPlatformAdmin("nojs-notify-admin");
  const employer = await createVerifiedEmployer("nojs-notify", "No Script Notices Ltd", admin);
  // One with no page to go to, on top of the three that verifying an employer makes.
  await addNotifications(employer, [{ kind: "something_new" }]);

  await signIn(page, employer.email);
  await expect(inHeader(page)).toHaveText("Notifications 4 unread");
  await page.goto(NOTIFICATIONS);
  await expect(heading(page)).toBeVisible();
  await expect(page.getByRole("main")).toContainText("You have 4 unread notifications.");
  await expect(sentences(page)).toHaveText([
    "You have a new notification.",
    "T-Placement has verified No Script Notices Ltd.",
    "T-Placement has checked your risk assessment.",
    "T-Placement has checked your employer's liability insurance.",
  ]);
  await expect(unreadMarks(page)).toHaveCount(4);

  // Opening one: the form marks it as read and sends the browser on to its page.
  await rowSaying(page, "T-Placement has verified No Script Notices Ltd.").getByRole("button", { name: "View your checks" }).click();
  await expect(page).toHaveURL("/employer/organisation/verification");
  await expect(page.getByRole("heading", { name: "Checks and documents", level: 1 })).toBeVisible();
  await expect(inHeader(page)).toHaveText("Notifications 3 unread");
  expect((await inboxOf(employer)).filter((notification) => notification.read_at !== null).map((notification) => notification.kind)).toEqual([
    "organisation_verified",
  ]);

  // One with nowhere to go is marked as read where it is.
  await page.goto(NOTIFICATIONS);
  const general = rowSaying(page, "You have a new notification.");
  await general.getByRole("button", { name: "Mark as read" }).click();
  await expect(page).toHaveURL(NOTIFICATIONS);
  await expect(general.getByText("Unread", { exact: true })).toHaveCount(0);
  await expect(general.getByRole("button")).toHaveCount(0);
  await expect(page.getByRole("main")).toContainText("You have 2 unread notifications.");
  await expect(inHeader(page)).toHaveText("Notifications 2 unread");

  // The rest at once.
  await page.getByRole("button", { name: "Mark all as read" }).click();
  await expect(page).toHaveURL(`${NOTIFICATIONS}?notice=all-read`);
  await expect(statusSaying(page, "Your notifications have been marked as read.")).toBeVisible();
  await expect(page.getByRole("main")).toContainText("You have no unread notifications.");
  await expect(unreadMarks(page)).toHaveCount(0);
  await expect(page.getByRole("main").getByRole("button")).toHaveCount(0);
  await expect(inHeader(page)).toHaveText("Notifications");
  expect(await unreadCountOf(employer)).toBe(0);
});

test("somebody else's notification is refused with no JavaScript, and the page says so", async ({ page }) => {
  const account = await createAccount("nojs-notify-mine");
  const other = await createAccount("nojs-notify-theirs");
  await addNotifications(account, [{ kind: "listing_paused" }]);
  const [theirs] = await addNotifications(other, [{ kind: "listing_closed" }]);
  if (!theirs) throw new Error("The notification was not made");

  await signIn(page, account.email);
  await page.goto(NOTIFICATIONS);
  await expect(sentences(page)).toHaveText(["T-Placement has paused one of your listings."]);

  // The other person's id, put into the form on this person's own notification.
  await rows(page)
    .first()
    .locator('input[type="hidden"][name="id"]')
    .evaluate((input, id) => {
      (input as HTMLInputElement).value = id;
    }, theirs.id);
  await rows(page).first().getByRole("button", { name: "Mark as read" }).click();
  await expect(alertSaying(page, "That notification could not be found. Go back to your notifications and try again.")).toBeVisible();
  await expect(sentences(page)).toHaveText(["T-Placement has paused one of your listings."]);
  await expect(unreadMarks(page)).toHaveCount(1);
  expect(await unreadCountOf(account)).toBe(1);
  expect(await unreadCountOf(other)).toBe(1);
});
