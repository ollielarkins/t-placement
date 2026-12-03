import { expect, test } from "@playwright/test";
import { createEmployer, signIn } from "./support/people";
import { alertSaying, listingIds, listingRow, verifiedEmployer } from "./support/pipeline";
import { daysFromToday } from "./support/world";

const DESCRIPTION =
  "You will work alongside our maintenance engineers on panel wiring, testing and fault finding. A named supervisor will look after you.";

test("creating a draft with only a title, finishing it and publishing it", async ({ page }) => {
  const employer = await verifiedEmployer("listing-create", "Bright Sparks Engineering Ltd");
  await signIn(page, employer.email);

  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Listings" }).click();
  await expect(page.getByRole("heading", { name: "Listings", level: 1 })).toBeVisible();
  await expect(page.getByText("You have not created a listing yet")).toBeVisible();
  await page.getByRole("link", { name: "Create your first listing" }).click();
  await expect(page.getByRole("heading", { name: "Create a listing" })).toBeVisible();

  // The form starts from the organisation's own address and the usual numbers.
  await expect(page.getByLabel("Address line 1")).toHaveValue("1 Test Street");
  await expect(page.getByLabel("Town or city")).toHaveValue("Bedford");
  await expect(page.getByLabel("Postcode")).toHaveValue("MK40 1AB");
  await expect(page.getByLabel("Region")).toHaveValue("east_of_england");
  await expect(page.getByLabel("Total hours")).toHaveValue("315");
  await expect(page.getByLabel("Number of places")).toHaveValue("1");
  await expect(page.getByRole("radio", { name: "On site", exact: true })).toBeChecked();

  // A title is always needed, and what was typed comes back with the message.
  await page.getByLabel("Title").fill("El");
  await page.getByLabel("Postcode").fill("");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(alertSaying(page, "There is a problem")).toBeVisible();
  await expect(page.getByText("Enter a longer title, at least 3 characters")).toBeVisible();
  await expect(page.getByLabel("Title")).toHaveValue("El");

  // Nothing but a title is needed to save a draft.
  await page.getByLabel("Title").fill("Electrical engineering placement");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("status")).toContainText("Your listing has been saved as a draft.");
  await expect(page.getByRole("heading", { name: "Electrical engineering placement", level: 1 })).toBeVisible();
  const [listingId] = await listingIds(employer.organisationId);
  await expect(page).toHaveURL(`/employer/listings/${listingId}?notice=listing-created`);
  expect(await listingRow(listingId!)).toMatchObject({ status: "draft", title: "Electrical engineering placement", postcode: null });

  // The page says what is still needed, and does not offer to publish until it is there.
  await expect(page.getByText("Only your organisation can see this draft.")).toBeVisible();
  const todo = page.getByRole("listitem").filter({ hasText: "To do" });
  await expect(todo).toHaveText([
    /A description of at least 50 characters.*There is no description yet\./,
    /A route/,
    /A postcode/,
    /A start date/,
  ]);
  await expect(page.getByRole("listitem").filter({ hasText: "Done" })).toHaveText([
    /Your organisation is verified/,
    /A closing date that has not passed, or no closing date/,
  ]);
  await expect(page.getByRole("button", { name: "Publish listing" })).toHaveCount(0);

  // Fill in the rest.
  await page.getByRole("link", { name: "Change listing" }).click();
  await expect(page.getByRole("heading", { name: "Change this listing" })).toBeVisible();
  await expect(page.getByLabel("Title")).toHaveValue("Electrical engineering placement");
  await page.getByLabel("Description").fill(DESCRIPTION);
  await page.getByLabel("Route").selectOption({ label: "Engineering and manufacturing" });
  await page
    .getByLabel("T Level subjects this placement suits")
    .fill("Design and development for engineering and manufacturing\nMaintenance, installation and repair for engineering and manufacturing");
  await page.getByLabel("Partly on site, partly remote").check();
  await page.getByLabel("Postcode").fill("mk401ab");
  await page.getByLabel("Start date").fill(daysFromToday(30));
  await page.getByLabel("End date").fill(daysFromToday(120));
  await page.getByLabel("Pattern").selectOption("day_release");
  await page.getByLabel("Number of places").fill("2");
  await page.getByLabel("Closing date for applications").fill(daysFromToday(14));
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("status")).toContainText("Your changes have been saved.");

  expect(await listingRow(listingId!)).toMatchObject({
    status: "draft",
    description: DESCRIPTION,
    route_id: 9,
    subjects: [
      "Design and development for engineering and manufacturing",
      "Maintenance, installation and repair for engineering and manufacturing",
    ],
    remote_mode: "hybrid",
    postcode: "MK40 1AB",
    places: 2,
    hours_total: 315,
    start_date: daysFromToday(30),
    end_date: daysFromToday(120),
    pattern: "day_release",
    closing_date: daysFromToday(14),
  });

  // The listing reads as a student will see it.
  await expect(page.getByText("This is what students see.")).toBeVisible();
  await expect(page.getByText("Bright Sparks Engineering Ltd")).toBeVisible();
  await expect(page.getByText(DESCRIPTION)).toBeVisible();
  await expect(page.getByText("Engineering and manufacturing", { exact: true })).toBeVisible();
  await expect(page.getByText("Partly on site, partly remote")).toBeVisible();
  await expect(page.getByText("315 hours in total")).toBeVisible();
  await expect(page.getByText("2 places", { exact: true })).toBeVisible();

  // Everything is there now, so it can be published.
  await expect(page.getByRole("listitem").filter({ hasText: "To do" })).toHaveCount(0);
  await page.getByRole("button", { name: "Publish listing" }).click();
  await expect(page.getByRole("status")).toContainText("Your listing is live. Students can now apply.");
  await expect(page.getByText("Students can see this listing and apply.")).toBeVisible();
  expect(await listingRow(listingId!)).toMatchObject({ status: "live" });

  // It is on the list, under "Live".
  await page.getByRole("link", { name: "Back to listings" }).click();
  await expect(page.getByRole("link", { name: "Live (1)" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Drafts (0)" })).toBeVisible();
  const row = page.getByRole("row").filter({ hasText: "Electrical engineering placement" });
  await expect(row).toContainText("Live");
  await expect(row).toContainText("None yet");
});

test("an employer that has not been verified can save drafts but is not offered Publish", async ({ page }) => {
  const employer = await createEmployer("listing-unverified");
  await signIn(page, employer.email);
  await page.goto("/employer/listings/new");
  await page.getByLabel("Title").fill("Software testing placement");
  await page.getByLabel("Description").fill(DESCRIPTION);
  await page.getByLabel("Route").selectOption({ label: "Digital" });
  await page.getByLabel("Start date").fill(daysFromToday(30));
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("status")).toContainText("Your listing has been saved as a draft.");

  // Everything about the listing is ready; only the organisation is not.
  await expect(page.getByRole("listitem").filter({ hasText: "To do" })).toHaveText([
    /Your organisation is verified.*We have not verified your organisation yet\./,
  ]);
  await expect(page.getByText("You cannot publish yet")).toBeVisible();
  await expect(page.getByRole("button", { name: "Publish listing" })).toHaveCount(0);
  await page.getByRole("link", { name: "See what we need from you" }).click();
  await expect(page).toHaveURL("/employer/organisation/verification");
});
