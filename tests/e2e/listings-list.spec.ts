import { expect, test } from "@playwright/test";
import { signIn } from "./support/people";
import { longDate, verifiedEmployer } from "./support/pipeline";
import {
  actingAs,
  applyTo,
  createCollege,
  createStudent,
  daysFromToday,
  publishListing,
  setListingStatus,
} from "./support/world";

test("the list of listings has tabs with counts and is shown a page at a time", async ({ page }) => {
  const employer = await verifiedEmployer("listing-list");
  const client = await actingAs(employer);
  const drafts = await client
    .from("listings")
    .insert(
      Array.from({ length: 26 }, (_, index) => ({
        employer_id: employer.organisationId,
        title: `Draft placement ${String(index + 1).padStart(2, "0")}`,
      })),
    )
    .select("id");
  expect(drafts.data).toHaveLength(26);
  await publishListing(employer, { title: "Live placement" });
  const closedId = await publishListing(employer, { title: "Closed placement" });
  await setListingStatus(employer, closedId, "closed");

  await signIn(page, employer.email);
  await page.goto("/employer/listings");
  const tabs = page.getByRole("navigation", { name: "Listings by status" });
  await expect(tabs.getByRole("link")).toHaveText(["All (28)", "Drafts (26)", "Live (1)", "Paused (0)", "Closed (1)"]);
  await expect(tabs.getByRole("link", { name: "All (28)" })).toHaveAttribute("aria-current", "page");

  // 25 to a page, newest first.
  const rows = page.getByRole("table", { name: "Your listings" }).locator("tbody tr");
  await expect(rows).toHaveCount(25);
  await expect(rows.nth(0)).toContainText("Closed placement");
  await expect(rows.nth(1)).toContainText("Live placement");
  const pager = page.getByRole("navigation", { name: "Pages of listings" });
  await expect(pager).toContainText("Showing 1 to 25 of 28");
  await expect(pager).toContainText("Page 1 of 2");
  await expect(pager.getByRole("link", { name: "Previous page" })).toHaveCount(0);
  await pager.getByRole("link", { name: "Next page" }).click();
  await expect(page).toHaveURL("/employer/listings?page=2");
  await expect(rows).toHaveCount(3);
  await expect(pager).toContainText("Showing 26 to 28 of 28");
  await expect(pager.getByRole("link", { name: "Next page" })).toHaveCount(0);
  await pager.getByRole("link", { name: "Previous page" }).click();
  await expect(page).toHaveURL("/employer/listings");

  // A tab keeps to its status across its pages.
  await tabs.getByRole("link", { name: "Drafts (26)" }).click();
  await expect(page).toHaveURL("/employer/listings?status=draft");
  await expect(tabs.getByRole("link", { name: "Drafts (26)" })).toHaveAttribute("aria-current", "page");
  await expect(rows).toHaveCount(25);
  await expect(rows.filter({ hasText: "Draft placement" })).toHaveCount(25);
  await pager.getByRole("link", { name: "Next page" }).click();
  await expect(page).toHaveURL("/employer/listings?status=draft&page=2");
  await expect(rows).toHaveCount(1);

  await tabs.getByRole("link", { name: "Live (1)" }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("Live placement");
  await expect(pager).toHaveCount(0);

  await tabs.getByRole("link", { name: "Paused (0)" }).click();
  await expect(page.getByText("No listings here")).toBeVisible();
  await expect(page.getByRole("table")).toHaveCount(0);

  // An address that asks for a page that is not there, or a status that does not exist,
  // gets the nearest real thing rather than an error.
  await page.goto("/employer/listings?page=99");
  await expect(pager).toContainText("Page 2 of 2");
  await expect(rows).toHaveCount(3);
  await page.goto("/employer/listings?status=nonsense&page=-4");
  await expect(tabs.getByRole("link", { name: "All (28)" })).toHaveAttribute("aria-current", "page");
  await expect(pager).toContainText("Page 1 of 2");
});

test("each listing shows its places, dates and how many applications it has", async ({ page }) => {
  const employer = await verifiedEmployer("listing-row");
  const college = await createCollege("listing-row");
  const [closing, start, end] = [daysFromToday(20), daysFromToday(40), daysFromToday(140)];
  const listingId = await publishListing(employer, {
    title: "Placement with applications",
    places: 3,
    start_date: start,
    end_date: end,
    closing_date: closing,
  });
  await publishListing(employer, { title: "Placement nobody has applied to", start_date: start, end_date: null, closing_date: null });
  await applyTo(await createStudent(college, "Alex Student"), listingId);
  await applyTo(await createStudent(college, "Billie Student"), listingId);

  await signIn(page, employer.email);
  await page.goto("/employer/listings");
  const row = page.getByRole("row").filter({ hasText: "Placement with applications" });
  await expect(row.getByRole("cell")).toHaveText([
    "Placement with applications",
    "Live",
    "3",
    `${longDate(start)} to ${longDate(end)}`,
    longDate(closing),
    "2 applications, 2 new",
  ]);
  const quiet = page.getByRole("row").filter({ hasText: "Placement nobody has applied to" });
  await expect(quiet.getByRole("cell")).toHaveText([
    "Placement nobody has applied to",
    "Live",
    "1",
    `From ${longDate(start)}`,
    "None",
    "None yet",
  ]);

  // The count leads to that listing's applications.
  await expect(row.getByRole("link", { name: "2 applications, 2 new" })).toHaveAttribute(
    "href",
    `/employer/applications?status=all&listing=${listingId}`,
  );
});
