import { expect, test } from "@playwright/test";
import { signIn } from "./support/people";
import { verifiedEmployer } from "./support/pipeline";
import {
  actingAs,
  applyTo,
  createCollege,
  createStudent,
  daysFromToday,
  publishListing,
  setApplicationStatus,
  setListingStatus,
  withdrawApplication,
} from "./support/world";

test("the list of applications: tabs with counts, pages, and one listing at a time", async ({ page }) => {
  // Setting this up takes a while: 27 listings are published and applied to, one at a time.
  // On a busy machine, or on the Cloudflare build, the usual 45 seconds is not enough.
  test.setTimeout(120_000);
  const employer = await verifiedEmployer("application-list");
  const college = await createCollege("application-list", { name: "Riverside College" });
  const student = await createStudent(college, "Alex Student");

  // One student applies to 27 listings, which is enough for a second page.
  const client = await actingAs(employer);
  const made = await client
    .from("listings")
    .insert(
      Array.from({ length: 27 }, (_, index) => ({
        employer_id: employer.organisationId,
        title: `Placement ${String(index + 1).padStart(2, "0")}`,
        description: "Work alongside our engineers on wiring, testing and fault finding, with a named supervisor.",
        route_id: 9,
        postcode: "MK40 1AB",
        start_date: daysFromToday(30),
        places: 2,
      })),
    )
    .select("id, title");
  expect(made.data).toHaveLength(27);
  const listings = (made.data as { id: string; title: string }[]).sort((a, b) => a.title.localeCompare(b.title));
  const applications: string[] = [];
  for (const listing of listings) {
    await setListingStatus(employer, listing.id, "live");
    applications.push(await applyTo(student, listing.id));
  }
  // Placement 01 to 04 are moved on; the rest stay new.
  await setApplicationStatus(employer, applications[0]!, "shortlisted");
  await setApplicationStatus(employer, applications[1]!, "offered");
  await setApplicationStatus(employer, applications[2]!, "rejected", "Not this time.");
  await withdrawApplication(student, applications[3]!);

  await signIn(page, employer.email);
  await page.goto("/employer/applications");
  const tabs = page.getByRole("navigation", { name: "Applications by status" });
  await expect(tabs.getByRole("link")).toHaveText([
    "New (23)",
    "Shortlisted (1)",
    "Offer made (1)",
    "Offer accepted (0)",
    "Not successful (1)",
    "Withdrawn (1)",
    "All (27)",
  ]);
  const rows = page.getByRole("table", { name: "Applications" }).locator("tbody tr");
  await expect(rows).toHaveCount(23);
  // Newest first: the last listing applied to is at the top.
  await expect(rows.first()).toContainText("Placement 27");
  await expect(rows.last()).toContainText("Placement 05");
  await expect(page.getByRole("navigation", { name: "Pages of applications" })).toHaveCount(0);

  for (const [tab, title] of [
    ["Shortlisted (1)", "Placement 01"],
    ["Offer made (1)", "Placement 02"],
    ["Not successful (1)", "Placement 03"],
    ["Withdrawn (1)", "Placement 04"],
  ] as const) {
    await tabs.getByRole("link", { name: tab }).click();
    await expect(tabs.getByRole("link", { name: tab })).toHaveAttribute("aria-current", "page");
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText(title);
  }
  await tabs.getByRole("link", { name: "Offer accepted (0)" }).click();
  await expect(page.getByText("No applications here")).toBeVisible();

  // "All" runs to a second page.
  await tabs.getByRole("link", { name: "All (27)" }).click();
  await expect(page).toHaveURL("/employer/applications?status=all");
  await expect(rows).toHaveCount(25);
  const pager = page.getByRole("navigation", { name: "Pages of applications" });
  await expect(pager).toContainText("Showing 1 to 25 of 27");
  await pager.getByRole("link", { name: "Next page" }).click();
  await expect(page).toHaveURL("/employer/applications?status=all&page=2");
  await expect(rows).toHaveCount(2);
  await expect(rows.last()).toContainText("Placement 01");
  await page.goto("/employer/applications?status=all&page=99");
  await expect(pager).toContainText("Page 2 of 2");
  // An unknown status opens the list where it usually opens.
  await page.goto("/employer/applications?status=nonsense");
  await expect(tabs.getByRole("link", { name: "New (23)" })).toHaveAttribute("aria-current", "page");

  // Narrowed to one listing: counts, tabs and rows are that listing's alone.
  await page.goto(`/employer/applications?status=all&listing=${listings[1]!.id}`);
  await expect(page.getByText("Showing applications for Placement 02 only.")).toBeVisible();
  await expect(tabs.getByRole("link")).toHaveText([
    "New (0)",
    "Shortlisted (0)",
    "Offer made (1)",
    "Offer accepted (0)",
    "Not successful (0)",
    "Withdrawn (0)",
    "All (1)",
  ]);
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("Placement 02");
  // The tabs keep to that listing.
  await tabs.getByRole("link", { name: "Offer made (1)" }).click();
  await expect(page).toHaveURL(`/employer/applications?status=offered&listing=${listings[1]!.id}`);
  await expect(rows).toHaveCount(1);
  await tabs.getByRole("link", { name: "New (0)" }).click();
  await expect(page).toHaveURL(`/employer/applications?listing=${listings[1]!.id}`);
  await expect(page.getByText("No applications here")).toBeVisible();
  await page.getByRole("link", { name: "See applications for all listings" }).click();
  await expect(page).toHaveURL("/employer/applications");
  await expect(rows).toHaveCount(23);
});

test("before anyone has applied, the list says so", async ({ page }) => {
  const employer = await verifiedEmployer("application-empty");
  const listingId = await publishListing(employer, { title: "Quiet placement" });
  await signIn(page, employer.email);

  await page.goto("/employer/applications");
  await expect(page.getByText("No applications yet")).toBeVisible();
  await expect(page.getByText("Students apply to your live listings.")).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Applications by status" })).toHaveCount(0);
  await page.getByRole("link", { name: "See your listings" }).click();
  await expect(page).toHaveURL("/employer/listings");

  await page.goto(`/employer/applications?listing=${listingId}`);
  await expect(page.getByText("Showing applications for Quiet placement only.")).toBeVisible();
  await expect(page.getByText("Nobody has applied to this listing yet")).toBeVisible();
});
