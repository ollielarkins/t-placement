import { expect, test } from "@playwright/test";
import { PASSWORD } from "./support/people";
import { listingIds, listingRow, verifiedEmployer } from "./support/pipeline";
import { daysFromToday } from "./support/world";

// With JavaScript switched off (see playwright.config.ts): every listing form is a plain
// web form, and each button that changes something is a form of its own.

test("a listing from draft to closed with no JavaScript", async ({ page }) => {
  const employer = await verifiedEmployer("nojs-listing");
  await page.goto("/sign-in");
  await page.getByLabel("Email address").fill(employer.email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/employer");

  // A form with problems comes back with what was typed and a message by each field.
  await page.goto("/employer/listings/new");
  await page.getByLabel("Title").fill("Software testing placement");
  await page.getByLabel("Description").fill("Testing our booking system alongside the developers who build it.");
  await page.getByLabel("Route").selectOption({ label: "Digital" });
  await page.getByLabel("Remote", { exact: true }).check();
  await page.getByLabel("Postcode").fill("not a postcode");
  await page.getByLabel("Number of places").fill("0");
  await page.getByLabel("Total hours").fill("lots");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "There is a problem" })).toBeVisible();
  await expect(page.getByText("Enter a full UK postcode, like SG18 8RH")).toBeVisible();
  await expect(page.getByText("Enter how many places there are, from 1 to 100")).toBeVisible();
  await expect(page.getByText("Enter the total hours, from 1 to 2,000")).toBeVisible();
  await expect(page.getByLabel("Title")).toHaveValue("Software testing placement");
  await expect(page.getByLabel("Route")).toHaveValue("7");
  await expect(page.getByLabel("Remote", { exact: true })).toBeChecked();
  await expect(page.getByLabel("Postcode")).toHaveValue("not a postcode");
  expect(await listingIds(employer.organisationId)).toEqual([]);

  await page.getByLabel("Postcode").fill("MK40 1AB");
  await page.getByLabel("Number of places").fill("2");
  await page.getByLabel("Total hours").fill("320");
  await page.getByLabel("Start date").fill(daysFromToday(30));
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("status")).toContainText("Your listing has been saved as a draft.");
  const [listingId] = await listingIds(employer.organisationId);
  await expect(page).toHaveURL(`/employer/listings/${listingId}?notice=listing-created`);
  expect(await listingRow(listingId!)).toMatchObject({ status: "draft", remote_mode: "remote", places: 2, hours_total: 320 });

  // Change it.
  await page.getByRole("link", { name: "Change listing" }).click();
  await expect(page.getByLabel("Title")).toHaveValue("Software testing placement");
  await page.getByLabel("Title").fill("Software testing and support placement");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("status")).toContainText("Your changes have been saved.");
  await expect(page.getByRole("heading", { name: "Software testing and support placement", level: 1 })).toBeVisible();

  // Publish, pause, publish again, then close on the confirmation page.
  await page.getByRole("button", { name: "Publish listing" }).click();
  await expect(page.getByRole("status")).toContainText("Your listing is live. Students can now apply.");
  expect(await listingRow(listingId!)).toMatchObject({ status: "live" });
  await page.getByRole("button", { name: "Pause listing" }).click();
  await expect(page.getByRole("status")).toContainText("Your listing is paused.");
  expect(await listingRow(listingId!)).toMatchObject({ status: "paused" });
  await page.getByRole("button", { name: "Publish listing again" }).click();
  await expect(page.getByRole("status")).toContainText("Your listing is live.");
  await page.getByRole("link", { name: "Close listing" }).click();
  await expect(page.getByRole("heading", { name: "Close this listing?" })).toBeVisible();
  await page.getByRole("button", { name: "Close listing" }).click();
  await expect(page.getByRole("status")).toContainText("Your listing is closed. Nobody else can apply.");
  expect(await listingRow(listingId!)).toMatchObject({ status: "closed" });
});

test("deleting a draft with no JavaScript", async ({ page }) => {
  const employer = await verifiedEmployer("nojs-listing-delete");
  await page.goto("/sign-in");
  await page.getByLabel("Email address").fill(employer.email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/employer");

  await page.goto("/employer/listings/new");
  await page.getByLabel("Title").fill("Draft that will go");
  await page.getByRole("button", { name: "Save draft" }).click();
  const [listingId] = await listingIds(employer.organisationId);
  await expect(page).toHaveURL(`/employer/listings/${listingId}?notice=listing-created`);

  await page.getByRole("link", { name: "Delete draft" }).click();
  await expect(page.getByRole("heading", { name: "Delete this draft?" })).toBeVisible();
  await page.getByRole("button", { name: "Delete draft" }).click();
  await expect(page).toHaveURL("/employer/listings?notice=listing-deleted");
  await expect(page.getByRole("status")).toContainText("The draft has been deleted.");
  await expect(page.getByText("You have not created a listing yet")).toBeVisible();
  expect(await listingIds(employer.organisationId)).toEqual([]);
});
