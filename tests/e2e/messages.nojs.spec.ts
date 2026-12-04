import { expect, test } from "@playwright/test";
import { PASSWORD } from "./support/people";
import { cardCalled, messagesOn, notificationsFor, verifiedEmployer } from "./support/pipeline";
import {
  applyTo,
  createCollege,
  createStudent,
  publishListing,
  sendMessage,
  threadFor,
  withdrawApplication,
} from "./support/world";

// With JavaScript switched off (see playwright.config.ts).

test("reading and answering a thread with no JavaScript", async ({ page }) => {
  const employer = await verifiedEmployer("nojs-message");
  const college = await createCollege("nojs-message");
  const student = await createStudent(college, "Alex Student");
  const applicationId = await applyTo(student, await publishListing(employer));
  const threadId = await threadFor({ applicationId });
  await sendMessage(student, threadId, "What time should I arrive on the first day?");

  await page.goto("/sign-in");
  await page.getByLabel("Email address").fill(employer.email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/employer");

  await page.goto(`/employer/applications/${applicationId}`);
  const card = cardCalled(page, /^Messages with/);
  await expect(card.getByRole("listitem")).toHaveText([/^Alex Student, student on .*What time should I arrive on the first day\?$/]);
  await expect(card.getByText("The student's college can read these messages.")).toBeVisible();

  // An empty message comes back with its problem.
  await card.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "There is a problem" })).toBeVisible();
  await expect(card.getByText("Write a message")).toBeVisible();
  expect(await notificationsFor(employer.id, "message_received")).toEqual({ total: 1, unread: 1 });

  await card.getByLabel("Your message").fill("Please come to reception for 9 o'clock.\nAsk for Sam.");
  await card.getByRole("button", { name: "Send message" }).click();
  await expect(page).toHaveURL(`/employer/applications/${applicationId}?notice=message-sent#new-message`);
  await expect(card.getByRole("status")).toContainText("Your message has been sent.");
  await expect(card.getByRole("listitem")).toHaveCount(2);
  await expect(card.getByRole("listitem").last()).toContainText("Sam Tester (you) on");
  await expect(card.getByLabel("Your message")).toHaveValue("");
  expect((await messagesOn(threadId)).at(-1)).toEqual({
    sender_id: employer.id,
    body: "Please come to reception for 9 o'clock.\nAsk for Sam.",
  });
  expect(await notificationsFor(employer.id, "message_received")).toEqual({ total: 1, unread: 0 });
});

test("with no JavaScript, a message written before the application closed is not sent", async ({ page }) => {
  const employer = await verifiedEmployer("nojs-message-closing");
  const college = await createCollege("nojs-message-closing");
  const student = await createStudent(college, "Alex Student");
  const applicationId = await applyTo(student, await publishListing(employer));
  const threadId = await threadFor({ applicationId });

  await page.goto("/sign-in");
  await page.getByLabel("Email address").fill(employer.email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/employer");

  await page.goto(`/employer/applications/${applicationId}`);
  const card = cardCalled(page, /^Messages with/);
  await card.getByLabel("Your message").fill("Are you free to come in on Tuesday?");
  // The student withdraws while the employer is still writing.
  await withdrawApplication(student, applicationId);
  await card.getByRole("button", { name: "Send message" }).click();

  // The page comes back as it now is: closed, with the reason, and no box.
  await expect(card.getByText("This conversation is closed")).toBeVisible();
  await expect(card.getByText("The student withdrew this application, so no more messages can be sent.")).toBeVisible();
  await expect(card.getByRole("textbox")).toHaveCount(0);
  expect(await messagesOn(threadId)).toEqual([]);
});
