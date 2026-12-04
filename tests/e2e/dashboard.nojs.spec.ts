import { expect, test } from "@playwright/test";
import { PASSWORD } from "./support/people";
import { cardCalled, verifiedEmployer } from "./support/pipeline";
import { applyTo, createCollege, createStudent, publishListing } from "./support/world";

// With JavaScript switched off (see playwright.config.ts).

test("the dashboard and its links with no JavaScript", async ({ page }) => {
  const employer = await verifiedEmployer("nojs-dashboard");
  const fresh = await verifiedEmployer("nojs-dashboard-new", "Fresh Engineering Ltd");
  const college = await createCollege("nojs-dashboard");
  await applyTo(await createStudent(college, "Alex Student"), await publishListing(employer));

  const signInAs = async (email: string) => {
    await page.goto("/sign-in");
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL("/employer");
  };

  // The numbers are plain links.
  await signInAs(employer.email);
  await expect(page.getByRole("heading", { name: "Hello, Sam", level: 1 })).toBeVisible();
  const waiting = page.getByRole("region", { name: "Waiting for you" }).getByRole("link");
  await expect(waiting.nth(0)).toHaveText(/^1\s*new application\s*Applications waiting for your answer\.$/);
  await waiting.nth(0).click();
  await expect(page).toHaveURL("/employer/applications");
  await expect(page.getByRole("link", { name: "Alex Student" })).toBeVisible();
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Dashboard" }).click();
  await page.getByRole("region", { name: "Where things stand" }).getByRole("link", { name: /live listing/ }).click();
  await expect(page).toHaveURL("/employer/listings?status=live");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in/);

  // And so are the first steps of an organisation with no listing yet.
  await signInAs(fresh.email);
  const steps = cardCalled(page, "First steps").getByRole("listitem");
  await expect(steps).toHaveCount(3);
  await steps.nth(1).getByRole("link", { name: "Create a listing" }).click();
  await expect(page).toHaveURL("/employer/listings/new");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});
