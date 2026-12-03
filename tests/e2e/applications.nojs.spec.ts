import { expect, test } from "@playwright/test";
import { PASSWORD } from "./support/people";
import { applicationRow, verifiedEmployer } from "./support/pipeline";
import { applyTo, createCollege, createStudent, publishListing } from "./support/world";

// With JavaScript switched off (see playwright.config.ts).

test("answering applications with no JavaScript", async ({ page }) => {
  const employer = await verifiedEmployer("nojs-application");
  const college = await createCollege("nojs-application");
  const listingId = await publishListing(employer, { places: 2 });
  const first = await applyTo(await createStudent(college, "Alex Student"), listingId);
  const second = await applyTo(await createStudent(college, "Billie Student"), listingId);

  await page.goto("/sign-in");
  await page.getByLabel("Email address").fill(employer.email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/employer");

  // Shortlist, then make an offer on its confirmation page.
  await page.goto("/employer/applications");
  await page.getByRole("link", { name: "Alex Student" }).click();
  await page.getByRole("button", { name: "Shortlist this application" }).click();
  await expect(page).toHaveURL(`/employer/applications/${first}?notice=application-shortlisted`);
  await expect(page.getByRole("status")).toContainText("You have shortlisted this application. The student has been told.");
  await page.getByRole("link", { name: "Make an offer" }).click();
  await page.getByRole("button", { name: "Make the offer" }).click();
  await expect(page).toHaveURL(`/employer/applications/${first}?notice=offer-made`);
  await expect(page.getByRole("status")).toContainText("You have made an offer. The student has been told.");
  expect(await applicationRow(first)).toMatchObject({ status: "offered" });

  // Not successful: the form comes back with its message and what was typed, then goes through.
  await page.goto(`/employer/applications/${second}`);
  await page.getByRole("link", { name: "Mark as not successful" }).click();
  await page.getByRole("button", { name: "Mark as not successful" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "There is a problem" })).toBeVisible();
  await expect(page.getByText("Give the student a reason")).toBeVisible();
  await page.getByLabel("Reason").fill("x".repeat(1001));
  await page.getByRole("button", { name: "Mark as not successful" }).click();
  await expect(page.getByText("Write a shorter reason, 1,000 characters or fewer")).toBeVisible();
  await expect(page.getByLabel("Reason")).toHaveValue("x".repeat(1001));
  await page.getByLabel("Reason").fill("We have filled the place we had. Thank you for applying.");
  await page.getByRole("button", { name: "Mark as not successful" }).click();
  await expect(page).toHaveURL(`/employer/applications/${second}?notice=application-not-successful`);
  await expect(page.getByRole("status")).toContainText("You have marked this application as not successful.");
  expect(await applicationRow(second)).toMatchObject({
    status: "rejected",
    status_reason: "We have filled the place we had. Thank you for applying.",
  });
});
