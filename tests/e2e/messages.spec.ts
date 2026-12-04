import { expect, test } from "@playwright/test";
import { signIn } from "./support/people";
import {
  alertSaying,
  cardCalled,
  messagesOn,
  notificationsFor,
  notificationsLink,
  setHiddenField,
  sharedAdmin,
  unreadCount,
  verifiedEmployer,
} from "./support/pipeline";
import {
  addColleague,
  addManyMessages,
  applyTo,
  createCollege,
  createStudent,
  deleteAccount,
  placeStudent,
  publishListing,
  sendMessage,
  setApplicationStatus,
  threadFor,
  withdrawApplication,
} from "./support/world";
import { signedInAs } from "./support/trust";

// The thread on the application page. The same component and the same action serve the
// thread on the placement page.

const messagesCard = (page: Parameters<typeof cardCalled>[0]) => cardCalled(page, /^Messages with/);

test("a thread shows who said what, oldest first, and a reply marks the notification read", async ({ page }) => {
  const employer = await verifiedEmployer("message-thread");
  const colleague = await addColleague(employer, "message-colleague", "member", "Robin Colleague");
  const college = await createCollege("message-thread");
  const student = await createStudent(college, "Alex Student");
  const admin = await sharedAdmin();
  const applicationId = await applyTo(student, await publishListing(employer));
  const threadId = await threadFor({ applicationId });

  await sendMessage(student, threadId, "Hello, is there somewhere to lock up a bike?");
  await sendMessage(colleague, threadId, "Yes, there is a bike shed by the gate.");
  await sendMessage(college.staff, threadId, "I am Alex's tutor. Ask me about term dates.");
  await sendMessage(admin, threadId, "Thank you both. We are here if you need us.");

  await signIn(page, employer.email);
  await page.goto(`/employer/applications/${applicationId}`);
  const card = messagesCard(page);
  await expect(card.getByRole("heading", { name: "Messages with Alex Student" })).toBeVisible();
  const messages = card.getByRole("listitem");
  await expect(messages).toHaveText([
    /^Alex Student, student on \d{1,2} [A-Z][a-z]+ \d{4} at \d{2}:\d{2}\s*Hello, is there somewhere to lock up a bike\?$/,
    /^Robin Colleague on .*Yes, there is a bike shed by the gate\.$/,
    /^Chris College, college staff on .*I am Alex's tutor\. Ask me about term dates\.$/,
    /^Pat Admin, T-Placement on .*Thank you both\. We are here if you need us\.$/,
  ]);

  // Always above the box: who else can read this, and that contact stays here.
  await expect(card.getByText("The student's college can read these messages.")).toBeVisible();
  await expect(card.getByText("Do not ask for a phone number, a personal email address or social media.")).toBeVisible();

  // Looking at the thread does not mark anything as read.
  expect(await notificationsFor(employer.id, "message_received")).toEqual({ total: 1, unread: 1 });
  const unreadBefore = await unreadCount(employer.id);
  await expect(notificationsLink(page)).toHaveText(new RegExp(`^Notifications\\s*${unreadBefore} unread$`));

  // Sending a message: it joins the thread as written, and nothing in it is run as HTML.
  const body = "Thanks Alex.\nSee you on Monday. <b>Bring</b> boots & <script>window.injected = true</script> a pen.";
  await card.getByLabel("Your message").fill(body);
  await card.getByRole("button", { name: "Send message" }).click();
  await expect(page).toHaveURL(`/employer/applications/${applicationId}?notice=message-sent#new-message`);
  await expect(card.getByRole("status")).toContainText("Your message has been sent.");
  await expect(messages).toHaveCount(5);
  await expect(messages.last()).toContainText("Sam Tester (you) on");
  expect(await messages.last().locator("p").last().textContent()).toBe(body);
  await expect(messages.last().locator("b, script")).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { injected?: boolean }).injected)).toBeUndefined();
  await expect(card.getByLabel("Your message")).toHaveValue("");
  expect((await messagesOn(threadId)).at(-1)).toEqual({ sender_id: employer.id, body });

  // The sender has plainly seen the thread: their notification for it is now read, and the
  // number in the header has gone down by one.
  expect(await notificationsFor(employer.id, "message_received")).toEqual({ total: 1, unread: 0 });
  expect(await unreadCount(employer.id)).toBe(unreadBefore - 1);
  await expect(notificationsLink(page)).toHaveText(new RegExp(`^Notifications\\s*${unreadBefore - 1} unread$`));
  // Nobody else's was touched.
  expect(await notificationsFor(colleague.id, "message_received")).toMatchObject({ unread: 1 });
  expect(await notificationsFor(student.id, "message_received")).toMatchObject({ unread: 1 });

  // The next message from the student tells the employer again.
  await sendMessage(student, threadId, "Thank you, see you then.");
  expect(await notificationsFor(employer.id, "message_received")).toEqual({ total: 2, unread: 1 });
  await page.reload();
  await expect(messages).toHaveCount(6);
  await expect(notificationsLink(page)).toHaveText(new RegExp(`^Notifications\\s*${unreadBefore} unread$`));
});

test("what someone wrote before their account was deleted stays, with the side it came from", async ({ page }) => {
  const employer = await verifiedEmployer("message-deleted");
  const colleague = await addColleague(employer, "message-former", "member", "Robin Colleague");
  const college = await createCollege("message-deleted");
  const student = await createStudent(college, "Alex Student");
  const applicationId = await applyTo(student, await publishListing(employer, { title: "Workshop assistant" }));
  const threadId = await threadFor({ applicationId });

  await sendMessage(student, threadId, "Hello, is there somewhere to park?");
  await sendMessage(colleague, threadId, "Yes, behind the workshop.");
  await sendMessage(college.staff, threadId, "Thank you. I am Alex's tutor.");
  await deleteAccount(colleague);
  await deleteAccount(college.staff);

  await signIn(page, employer.email);
  await page.goto(`/employer/applications/${applicationId}`);
  await expect(messagesCard(page).getByRole("listitem")).toHaveText([
    /^Alex Student, student on .*Hello, is there somewhere to park\?$/,
    /^Deleted account on .*Yes, behind the workshop\.$/,
    /^Deleted account, college staff on .*Thank you\. I am Alex's tutor\.$/,
  ]);

  // The list of conversations names the last writer the same way.
  await page.goto("/employer/messages");
  const conversation = page.getByRole("list", { name: "Conversations" }).getByRole("listitem").filter({ hasText: "Workshop assistant" });
  await expect(conversation).toContainText("Deleted account, college staff on");
  await expect(conversation).toContainText("Thank you. I am Alex's tutor.");
});

test("someone who has left is shown by the name they had then, whatever they call themselves since", async ({ page, browser }) => {
  const employer = await verifiedEmployer("message-leaver");
  const colleague = await addColleague(employer, "message-leaver", "member", "Robin Colleague");
  const college = await createCollege("message-leaver");
  const student = await createStudent(college, "Alex Student");
  const { placementId } = await placeStudent({ employer, college, student, listing: { title: "Bench fitting placement" } });
  const threadId = await threadFor({ placementId });
  await sendMessage(student, threadId, "Is there anywhere to park?");
  await sendMessage(colleague, threadId, "Yes, behind the workshop.");

  // The colleague leaves the organisation, then changes their name on their account page.
  const leaverPage = await signedInAs(browser, colleague);
  await leaverPage.goto("/employer/team/leave");
  await leaverPage.getByRole("button", { name: "Leave organisation" }).click();
  await expect(leaverPage).toHaveURL("/get-started?notice=organisation-left");
  await leaverPage.goto("/account");
  await leaverPage.getByLabel("Full name").fill("Robin Text Me Instead");
  await leaverPage.getByRole("button", { name: "Save name" }).click();
  await expect(leaverPage.getByRole("status")).toContainText("Your details have been saved.");
  await expect(leaverPage.getByLabel("Full name")).toHaveValue("Robin Text Me Instead");
  await leaverPage.context().close();

  // The thread shows the name they had when they left.
  await signIn(page, employer.email);
  await page.goto(`/employer/placements/${placementId}`);
  await expect(messagesCard(page).getByRole("listitem")).toHaveText([
    /^Alex Student, student on .*Is there anywhere to park\?$/,
    /^Robin Colleague on .*Yes, behind the workshop\.$/,
  ]);
  await expect(page.getByText("Text Me Instead")).toHaveCount(0);

  // So does the list of conversations.
  await page.goto("/employer/messages");
  const conversation = page
    .getByRole("list", { name: "Conversations" })
    .getByRole("listitem")
    .filter({ hasText: "Bench fitting placement" });
  await expect(conversation).toContainText("Robin Colleague on");
  await expect(conversation).toContainText("Yes, behind the workshop.");
  await expect(page.getByText("Text Me Instead")).toHaveCount(0);
});

test("a message has to say something and fit in 5,000 characters", async ({ page }) => {
  const employer = await verifiedEmployer("message-rules");
  const college = await createCollege("message-rules");
  const applicationId = await applyTo(await createStudent(college), await publishListing(employer));
  const threadId = await threadFor({ applicationId });
  await signIn(page, employer.email);
  await page.goto(`/employer/applications/${applicationId}`);
  const card = messagesCard(page);
  await expect(card.getByText("No messages yet.")).toBeVisible();

  await card.getByRole("button", { name: "Send message" }).click();
  await expect(alertSaying(page, "There is a problem")).toBeVisible();
  await expect(card.getByText("Write a message")).toBeVisible();
  // Only spaces and line breaks is the same as nothing: the box comes back empty.
  await card.getByLabel("Your message").fill("  \n \n  ");
  await card.getByRole("button", { name: "Send message" }).click();
  await expect(card.getByLabel("Your message")).toHaveValue("");
  await expect(card.getByText("Write a message")).toBeVisible();

  const tooLong = "x".repeat(5001);
  await card.getByLabel("Your message").fill(tooLong);
  await card.getByRole("button", { name: "Send message" }).click();
  await expect(card.getByText("Write a shorter message, 5,000 characters or fewer")).toBeVisible();
  await expect(card.getByLabel("Your message")).toHaveValue(tooLong);

  // Characters that show as nothing are not a message either.
  await card.getByLabel("Your message").fill("\u2800\u200b\u2800");
  await card.getByRole("button", { name: "Send message" }).click();
  await expect(card.getByText("Write a message", { exact: true })).toBeVisible();
  expect(await messagesOn(threadId)).toEqual([]);

  // Exactly 5,000 goes through. A line break counts as one character, as people count it.
  const longest = `${"x".repeat(2499)}\n${"y".repeat(2500)}`;
  await card.getByLabel("Your message").fill(longest);
  await card.getByRole("button", { name: "Send message" }).click();
  await expect(card.getByRole("status")).toContainText("Your message has been sent.");
  expect(await messagesOn(threadId)).toEqual([{ sender_id: employer.id, body: longest }]);
});

test("once an application is over its conversation can be read but not added to", async ({ page }) => {
  const employer = await verifiedEmployer("message-after");
  const college = await createCollege("message-after");
  const listingId = await publishListing(employer, { places: 2 });
  const rejected = await createStudent(college, "Alex Student");
  const rejectedId = await applyTo(rejected, listingId);
  const withdrawn = await createStudent(college, "Billie Student");
  const withdrawnId = await applyTo(withdrawn, listingId);
  await sendMessage(rejected, await threadFor({ applicationId: rejectedId }), "Could you tell me what I could improve?");
  await sendMessage(withdrawn, await threadFor({ applicationId: withdrawnId }), "Sorry, I have found another placement.");
  await setApplicationStatus(employer, rejectedId, "rejected", "We needed more experience with tools.");
  await withdrawApplication(withdrawn, withdrawnId);
  await signIn(page, employer.email);

  for (const [applicationId, earlier, why] of [
    [
      rejectedId,
      "Could you tell me what I could improve?",
      "You told the student this application was not successful, so no more messages can be sent.",
    ],
    [
      withdrawnId,
      "Sorry, I have found another placement.",
      "The student withdrew this application, so no more messages can be sent.",
    ],
  ] as const) {
    await page.goto(`/employer/applications/${applicationId}`);
    const card = messagesCard(page);
    await expect(card.getByRole("listitem")).toHaveCount(1);
    await expect(card.getByRole("listitem")).toContainText(earlier);
    await expect(card.getByText("This conversation is closed")).toBeVisible();
    await expect(card.getByText(why)).toBeVisible();
    await expect(card.getByText("The student's college can still read it.")).toBeVisible();
    // Nothing to write in and nothing to press.
    await expect(card.getByRole("textbox")).toHaveCount(0);
    await expect(card.getByRole("button")).toHaveCount(0);
  }
});

test("a message written before the application closed is refused, and what was typed is kept", async ({ page }) => {
  const employer = await verifiedEmployer("message-closing");
  const college = await createCollege("message-closing");
  const student = await createStudent(college, "Alex Student");
  const applicationId = await applyTo(student, await publishListing(employer));
  const threadId = await threadFor({ applicationId });
  await signIn(page, employer.email);

  await page.goto(`/employer/applications/${applicationId}`);
  const card = messagesCard(page);
  await card.getByLabel("Your message").fill("Are you free to come in on Tuesday?");
  // The student withdraws while the employer is still writing.
  await withdrawApplication(student, applicationId);
  await card.getByRole("button", { name: "Send message" }).click();
  await expect(alertSaying(page, "This conversation is closed.")).toBeVisible();
  await expect(card.getByLabel("Your message")).toHaveValue("Are you free to come in on Tuesday?");
  expect(await messagesOn(threadId)).toEqual([]);
  expect(await notificationsFor(student.id, "message_received")).toEqual({ total: 0, unread: 0 });

  // Opened again, the page says why and has no box.
  await page.goto(`/employer/applications/${applicationId}`);
  await expect(card.getByText("The student withdrew this application, so no more messages can be sent.")).toBeVisible();
  await expect(card.getByRole("textbox")).toHaveCount(0);
});

test("a long thread shows the latest messages first, with the rest one link away", async ({ page }) => {
  const employer = await verifiedEmployer("message-long");
  const college = await createCollege("message-long");
  const student = await createStudent(college);
  const applicationId = await applyTo(student, await publishListing(employer));
  const threadId = await threadFor({ applicationId });
  await addManyMessages(
    Array.from({ length: 53 }, (_, index) => ({ from: student, threadId, body: `Message number ${index + 1}.` })),
  );
  await signIn(page, employer.email);

  await page.goto(`/employer/applications/${applicationId}`);
  const card = messagesCard(page);
  await expect(card.getByText("Showing the latest 50 of 53 messages.")).toBeVisible();
  await expect(card.getByRole("listitem")).toHaveCount(50);
  await expect(card.getByRole("listitem").first()).toContainText("Message number 4.");
  await expect(card.getByRole("listitem").last()).toContainText("Message number 53.");

  await card.getByRole("link", { name: "Show earlier messages" }).click();
  await expect(page).toHaveURL(`/employer/applications/${applicationId}?messages=all#messages`);
  await expect(card.getByRole("listitem")).toHaveCount(53);
  await expect(card.getByRole("listitem").first()).toContainText("Message number 1.");
  await expect(card.getByText("Showing the latest")).toHaveCount(0);
});

test("messages cannot be sent to a thread that is not the employer's own", async ({ page, context }) => {
  const owner = await verifiedEmployer("message-owner");
  const other = await verifiedEmployer("message-other");
  const college = await createCollege("message-owner");
  const student = await createStudent(college);
  const ownerThread = await threadFor({ applicationId: await applyTo(student, await publishListing(owner)) });
  const ownApplicationId = await applyTo(student, await publishListing(other));
  const ownThread = await threadFor({ applicationId: ownApplicationId });
  await signIn(page, other.email);

  // The box carries its thread's id in a hidden field. Pointed at someone else's thread:
  await page.goto(`/employer/applications/${ownApplicationId}`);
  const card = messagesCard(page);
  await setHiddenField(page, "thread_id", ownerThread);
  await card.getByLabel("Your message").fill("Written into the wrong thread.");
  await card.getByRole("button", { name: "Send message" }).click();
  await expect(alertSaying(page, "We could not find that conversation.")).toBeVisible();
  await expect(card.getByLabel("Your message")).toHaveValue("Written into the wrong thread.");

  // And at something that is not a thread at all.
  await page.goto(`/employer/applications/${ownApplicationId}`);
  await setHiddenField(page, "thread_id", "not-a-thread");
  await card.getByLabel("Your message").fill("Written into nothing.");
  await card.getByRole("button", { name: "Send message" }).click();
  await expect(alertSaying(page, "We could not find that conversation.")).toBeVisible();

  // Signed out while the page is open.
  await page.goto(`/employer/applications/${ownApplicationId}`);
  await card.getByLabel("Your message").fill("Written after signing out.");
  await context.clearCookies();
  await card.getByRole("button", { name: "Send message" }).click();
  await expect(page).toHaveURL(/\/sign-in/);

  expect(await messagesOn(ownerThread)).toEqual([]);
  expect(await messagesOn(ownThread)).toEqual([]);
});

test("someone sending messages very quickly is asked to wait", async ({ page }) => {
  const employer = await verifiedEmployer("message-flood");
  const college = await createCollege("message-flood");
  const applicationId = await applyTo(await createStudent(college), await publishListing(employer));
  const threadId = await threadFor({ applicationId });
  for (let number = 1; number <= 10; number += 1) {
    await sendMessage(employer, threadId, `Quick message ${number}.`);
  }
  await signIn(page, employer.email);
  await page.goto(`/employer/applications/${applicationId}`);
  const card = messagesCard(page);
  await card.getByLabel("Your message").fill("One more straight away.");
  await card.getByRole("button", { name: "Send message" }).click();
  await expect(
    alertSaying(page, "You have sent a lot of messages in the last minute. Wait a minute, then send this one."),
  ).toBeVisible();
  await expect(card.getByLabel("Your message")).toHaveValue("One more straight away.");
  expect(await messagesOn(threadId)).toHaveLength(10);
});
