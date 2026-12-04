import { expect, test } from "@playwright/test";
import { PASSWORD } from "./support/people";
import { cardCalled, hoursOn, hoursRow, longDate, messagesOn, placementRow, reportsAbout, verifiedEmployer } from "./support/pipeline";
import { createCollege, createStudent, logHours, placeStudent, sendMessage, threadFor } from "./support/world";

// With JavaScript switched off (see playwright.config.ts).

test("running a placement, its hours, a concern and a message with no JavaScript", async ({ page }) => {
  const employer = await verifiedEmployer("nojs-placement");
  const college = await createCollege("nojs-placement", { name: "Bedford Test College" });
  const student = await createStudent(college, "Alex Student");
  const { placementId } = await placeStudent({ employer, college, student, start: false });
  const threadId = await threadFor({ placementId });
  await sendMessage(student, threadId, "What should I wear on the first day?");

  await page.goto("/sign-in");
  await page.getByLabel("Email address").fill(employer.email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/employer");

  // From the list to the placement, and confirming it has started.
  await page.goto("/employer/placements");
  await page.getByRole("link", { name: "Alex Student" }).click();
  await expect(page).toHaveURL(`/employer/placements/${placementId}`);
  const status = cardCalled(page, /^Status$/);
  await status.getByRole("button", { name: "Confirm the placement has started" }).click();
  await expect(page).toHaveURL(`/employer/placements/${placementId}?notice=placement-started`);
  await expect(page.getByRole("status")).toContainText("The placement has started.");
  expect(await placementRow(placementId)).toMatchObject({ status: "in_progress" });

  // Three days of hours: one is queried, the other two confirmed together.
  const odd = await logHours(student, placementId, { hours: 12, daysAgo: 3 });
  await logHours(student, placementId, { hours: 7, daysAgo: 2 });
  await logHours(student, placementId, { hours: 7.5, daysAgo: 1 });
  const oddDay = longDate((await hoursRow(odd))?.work_date as string);
  await page.goto(`/employer/placements/${placementId}`);
  const hours = cardCalled(page, /^Hours$/);
  await hours.getByRole("link", { name: `Query the hours for ${oddDay}` }).click();
  await expect(page.getByRole("heading", { name: "Query these hours?", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Query these hours" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "There is a problem" })).toBeVisible();
  await expect(page.getByText("Say what needs checking")).toBeVisible();
  await page.getByLabel("What needs checking?").fill("Twelve hours looks too many. Could you check?");
  await page.getByRole("button", { name: "Query these hours" }).click();
  await expect(page).toHaveURL(`/employer/placements/${placementId}?notice=hours-queried#hours`);
  await expect(hours.getByRole("status")).toHaveText("You have asked the student to check those hours. They have been told.");
  expect(await hoursRow(odd)).toMatchObject({ status: "queried", review_note: "Twelve hours looks too many. Could you check?" });

  await hours.getByRole("button", { name: "Confirm all 2 days (14.5 hours)" }).click();
  await expect(page).toHaveURL(new RegExp(`\\?notice=hours-confirmed&since=\\d+&until=\\d+#hours$`));
  await expect(hours.getByRole("status")).toHaveText(
    "You confirmed 2 days of hours, 14.5 hours in total. The student has been told.",
  );
  await expect(hours.getByText("14.5 of 315 hours confirmed")).toBeVisible();
  expect((await hoursOn(placementId)).map((row) => row.status)).toEqual(["queried", "confirmed", "confirmed"]);

  // Pausing: the reason is asked for again when it is missing, then the pause is made.
  await status.getByRole("link", { name: "Pause the placement" }).click();
  await page.getByRole("button", { name: "Pause the placement" }).click();
  await expect(page.getByText("Say why you are pausing the placement")).toBeVisible();
  await page.getByLabel("Reason for the pause").fill("The site is closed this week.");
  await page.getByRole("button", { name: "Pause the placement" }).click();
  await expect(page).toHaveURL(`/employer/placements/${placementId}?notice=placement-paused`);
  await expect(status.getByText("The site is closed this week.")).toBeVisible();
  await status.getByRole("button", { name: "Resume the placement" }).click();
  await expect(page).toHaveURL(`/employer/placements/${placementId}?notice=placement-resumed`);
  expect(await placementRow(placementId)).toMatchObject({ status: "in_progress" });

  // Reporting a concern.
  await cardCalled(page, "Worried about something?").getByRole("link", { name: "Report a concern" }).click();
  await expect(page.getByText("If someone is in immediate danger, call 999.")).toBeVisible();
  await expect(page.getByText("Your report goes to T-Placement and to the student's college, Bedford Test College.")).toBeVisible();
  await page.getByRole("button", { name: "Send report" }).click();
  await expect(page.getByText("Choose what kind of concern it is")).toBeVisible();
  await expect(page.getByText("Say what happened")).toBeVisible();
  await page.getByLabel("What happened?").fill("Alex was asked to work alone on the night shift.\nThat was never agreed.");
  await page.getByRole("button", { name: "Send report" }).click();
  // The words are kept while the missing answer is asked for.
  await expect(page.getByText("Choose what kind of concern it is")).toBeVisible();
  await expect(page.getByLabel("What happened?")).toHaveValue("Alex was asked to work alone on the night shift.\nThat was never agreed.");
  expect(await reportsAbout(placementId)).toEqual([]);
  await page.getByLabel("Safeguarding: someone may be at risk of harm").check();
  await page.getByRole("button", { name: "Send report" }).click();
  await expect(page.getByRole("heading", { name: "Your report has been sent", level: 1 })).toBeVisible();
  await expect(page.getByRole("status")).toContainText("Your report has been sent to T-Placement.");
  const reports = await reportsAbout(placementId);
  expect(reports).toHaveLength(1);
  expect(reports[0]).toMatchObject({
    raised_by: employer.id,
    category: "safeguarding",
    body: "Alex was asked to work alone on the night shift.\nThat was never agreed.",
  });
  await page.getByRole("link", { name: "Back to the placement" }).click();

  // The thread on the placement page.
  const thread = cardCalled(page, /^Messages with/);
  await expect(thread.getByRole("listitem")).toHaveText([/^Alex Student, student on .*What should I wear on the first day\?$/]);
  await thread.getByLabel("Your message").fill("Steel toe-capped boots. We will give you the rest.");
  await thread.getByRole("button", { name: "Send message" }).click();
  await expect(page).toHaveURL(`/employer/placements/${placementId}?notice=message-sent#new-message`);
  await expect(thread.getByRole("status")).toContainText("Your message has been sent.");
  await expect(thread.getByRole("listitem")).toHaveCount(2);
  expect((await messagesOn(threadId)).at(-1)).toEqual({
    sender_id: employer.id,
    body: "Steel toe-capped boots. We will give you the rest.",
  });
});
