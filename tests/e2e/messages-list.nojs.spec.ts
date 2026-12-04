import { expect, test } from "@playwright/test";
import { PASSWORD } from "./support/people";
import { cardCalled, verifiedEmployer } from "./support/pipeline";
import { createCollege, createStudent, placeStudent, sendMessage, threadFor } from "./support/world";

// With JavaScript switched off (see playwright.config.ts).

test("finding a conversation and answering it with no JavaScript", async ({ page }) => {
  const employer = await verifiedEmployer("nojs-inbox");
  const college = await createCollege("nojs-inbox");
  const student = await createStudent(college, "Alex Student");
  const { placementId } = await placeStudent({ employer, college, student, listing: { title: "Workshop assistant" } });
  await sendMessage(student, await threadFor({ placementId }), "Which entrance should I use?");

  await page.goto("/sign-in");
  await page.getByLabel("Email address").fill(employer.email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/employer");

  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Messages" }).click();
  const rows = page.getByRole("table", { name: "Conversations" }).locator("tbody tr");
  await expect(rows).toHaveCount(1);
  await expect(rows.locator("td").nth(1)).toHaveText("Placement: Workshop assistant");
  await expect(rows.locator("td").nth(2)).toContainText("Alex Student, student on ");
  await expect(rows.locator("td").nth(2)).toContainText("Which entrance should I use?");

  // The row leads to the thread, where the answer is written.
  await rows.getByRole("link", { name: "Alex Student" }).click();
  await expect(page).toHaveURL(`/employer/placements/${placementId}#messages`);
  const thread = cardCalled(page, /^Messages with/);
  await thread.getByLabel("Your message").fill("The staff entrance on Mill Lane.\nRing the bell.");
  await thread.getByRole("button", { name: "Send message" }).click();
  await expect(thread.getByRole("status")).toContainText("Your message has been sent.");

  // Back on the list, the conversation shows the answer.
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Messages" }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows.locator("td").nth(2)).toContainText("Sam Tester (you) on ");
  await expect(rows.locator("td").nth(2)).toContainText("The staff entrance on Mill Lane. …");
});
