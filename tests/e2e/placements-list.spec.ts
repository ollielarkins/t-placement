import { expect, test } from "@playwright/test";
import { signIn } from "./support/people";
import { longDate, placementRow, reviewHours, verifiedEmployer } from "./support/pipeline";
import {
  acceptOffer,
  applyTo,
  createCollege,
  createStudent,
  decidePlacement,
  logHours,
  placeStudent,
  publishListing,
  setApplicationStatus,
  setPlacementStatus,
  type College,
  type Student,
} from "./support/world";
import type { Employer } from "./support/people";

// The list of an organisation's placements: tabs with counts, and where the hours stand.

// A student accepts an offer on the listing: a placement waiting for the college.
async function acceptedPlacement(employer: Employer, student: Student, listingId: string): Promise<string> {
  const applicationId = await applyTo(student, listingId);
  await setApplicationStatus(employer, applicationId, "offered");
  return acceptOffer(student, applicationId);
}

async function students(college: College, names: string[]): Promise<Student[]> {
  return Promise.all(names.map((name) => createStudent(college, name)));
}

test("placements are gathered under tabs, each with a count and where the hours stand", async ({ page }) => {
  test.setTimeout(120_000);
  const employer = await verifiedEmployer("placement-list");
  const college = await createCollege("placement-list");
  const listingId = await publishListing(employer, { title: "Electrical engineering placement", places: 8, hours_total: 14 });
  const [waiting, approved, running, paused, complete, ended, rejected, cancelled] = await students(college, [
    "Avery Waiting",
    "Blake Approved",
    "Charlie Running",
    "Drew Paused",
    "Ellis Complete",
    "Frankie Ended",
    "Gray Rejected",
    "Harper Cancelled",
  ]);
  if (!waiting || !approved || !running || !paused || !complete || !ended || !rejected || !cancelled) {
    throw new Error("The students were not created");
  }
  await acceptedPlacement(employer, waiting, listingId);
  await placeStudent({ employer, college, student: approved, listingId, start: false });
  const runningPlacement = await placeStudent({ employer, college, student: running, listingId });
  await reviewHours(employer, await logHours(running, runningPlacement.placementId, { hours: 7, daysAgo: 2 }));
  await logHours(running, runningPlacement.placementId, { hours: 6.5, daysAgo: 1 });
  const pausedPlacement = await placeStudent({ employer, college, student: paused, listingId });
  await setPlacementStatus(employer, pausedPlacement.placementId, "paused", "Closed for stock take.");
  const completePlacement = await placeStudent({ employer, college, student: complete, listingId });
  await reviewHours(employer, await logHours(complete, completePlacement.placementId, { hours: 7, daysAgo: 2 }));
  await reviewHours(employer, await logHours(complete, completePlacement.placementId, { hours: 7, daysAgo: 1 }));
  await setPlacementStatus(employer, completePlacement.placementId, "complete");
  const endedPlacement = await placeStudent({ employer, college, student: ended, listingId });
  await setPlacementStatus(employer, endedPlacement.placementId, "ended_early", "The site closed.");
  await decidePlacement(college, await acceptedPlacement(employer, rejected, listingId), false, "Not this term.");
  await setPlacementStatus(cancelled, await acceptedPlacement(employer, cancelled, listingId), "cancelled");
  await signIn(page, employer.email);

  await page.goto("/employer/placements");
  for (const tab of [
    "Current (3)",
    "Waiting for the college (1)",
    "Finished (2)",
    "Not going ahead (2)",
    "Approved, not started (1)",
    "Hours to confirm (1)",
  ]) {
    await expect(page.getByRole("link", { name: tab })).toBeVisible();
  }
  const rows = page.getByRole("table", { name: "Placements" }).locator("tbody tr");

  // The list opens on current placements, newest first.
  await expect(page.getByRole("link", { name: "Current (3)" })).toHaveAttribute("aria-current", "page");
  await expect(rows).toHaveCount(3);
  await expect(rows).toContainText([/Drew Paused/, /Charlie Running/, /Blake Approved/]);
  const dates = await placementRow(runningPlacement.placementId);
  const runningRow = rows.filter({ hasText: "Charlie Running" });
  await expect(runningRow.locator("td")).toHaveText([
    "Charlie Running",
    "Electrical engineering placement",
    `${longDate(dates?.start_date as string)} to ${longDate(dates?.end_date as string)}`,
    "In progress",
    "7 of 14",
    /^6\.5 hours\s*1 day$/,
  ]);
  await expect(rows.filter({ hasText: "Blake Approved" }).locator("td")).toContainText([
    "Blake Approved",
    "Electrical engineering placement",
    " to ",
    "Approved, not started",
    "0 of 14",
    "None",
  ]);
  await expect(rows.filter({ hasText: "Drew Paused" })).toContainText("Paused");

  // The two tabs that pick out what is waiting for the employer.
  await page.getByRole("link", { name: "Hours to confirm (1)" }).click();
  await expect(page).toHaveURL("/employer/placements?status=hours-to-confirm");
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("Charlie Running");
  await page.getByRole("link", { name: "Approved, not started (1)" }).click();
  await expect(page).toHaveURL("/employer/placements?status=ready-to-start");
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("Blake Approved");

  await page.getByRole("link", { name: "Waiting for the college (1)" }).click();
  await expect(page).toHaveURL("/employer/placements?status=waiting");
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("Avery Waiting");
  await expect(rows).toContainText("Waiting for the college");

  await page.getByRole("link", { name: "Finished (2)" }).click();
  await expect(page).toHaveURL("/employer/placements?status=finished");
  await expect(rows).toHaveCount(2);
  await expect(rows.filter({ hasText: "Ellis Complete" })).toContainText("14 of 14");
  await expect(rows.filter({ hasText: "Ellis Complete" })).toContainText("Complete");
  await expect(rows.filter({ hasText: "Frankie Ended" })).toContainText("Ended early");

  await page.getByRole("link", { name: "Not going ahead (2)" }).click();
  await expect(page).toHaveURL("/employer/placements?status=not-going-ahead");
  await expect(rows).toHaveCount(2);
  await expect(rows.filter({ hasText: "Gray Rejected" })).toContainText("Not approved by the college");
  await expect(rows.filter({ hasText: "Harper Cancelled" })).toContainText("Cancelled");

  // An address with a tab that does not exist opens on current placements.
  await page.goto("/employer/placements?status=everything");
  await expect(page.getByRole("link", { name: "Current (3)" })).toHaveAttribute("aria-current", "page");
  await expect(rows).toHaveCount(3);
});

test("an organisation with no placements is told how they come about, and an empty tab says so", async ({ page }) => {
  const employer = await verifiedEmployer("placement-none");
  await signIn(page, employer.email);
  await page.goto("/employer/placements");
  await expect(page.getByText("No placements yet")).toBeVisible();
  await expect(page.getByText("A placement is created when a student accepts your offer.")).toBeVisible();
  await expect(page.getByRole("link", { name: "See your applications" })).toHaveAttribute("href", "/employer/applications");
  await expect(page.getByRole("navigation", { name: "Placements by status" })).toHaveCount(0);

  // With one placement waiting for a college, the other tabs are there and empty.
  const college = await createCollege("placement-none");
  await acceptedPlacement(employer, await createStudent(college, "Alex Student"), await publishListing(employer));
  await page.reload();
  await expect(page.getByRole("link", { name: "Current (0)" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByText("No placement is approved, in progress or paused at the moment.")).toBeVisible();
  await page.getByRole("link", { name: "Hours to confirm (0)" }).click();
  await expect(page.getByText("There are no hours waiting for you to confirm.")).toBeVisible();
  await page.getByRole("link", { name: "Finished (0)" }).click();
  await expect(page.getByText("No placement has finished yet.")).toBeVisible();
});

test("a long list of placements is shown a page at a time", async ({ page }) => {
  test.setTimeout(180_000);
  const employer = await verifiedEmployer("placement-pages");
  const college = await createCollege("placement-pages");
  const listingId = await publishListing(employer, { places: 26 });
  // 26 students accept an offer, a few at a time. The first to accept is the oldest placement.
  const first = await createStudent(college, "First Student");
  await acceptedPlacement(employer, first, listingId);
  for (let batch = 0; batch < 5; batch += 1) {
    const group = await students(college, [1, 2, 3, 4, 5].map((number) => `Student ${batch * 5 + number}`));
    await Promise.all(group.map((student) => acceptedPlacement(employer, student, listingId)));
  }
  await signIn(page, employer.email);

  await page.goto("/employer/placements?status=waiting");
  await expect(page.getByRole("link", { name: "Waiting for the college (26)" })).toBeVisible();
  const rows = page.getByRole("table", { name: "Placements" }).locator("tbody tr");
  await expect(rows).toHaveCount(25);
  const pager = page.getByRole("navigation", { name: "Pages of placements" });
  await expect(pager).toContainText("Showing 1 to 25 of 26");
  await expect(pager).toContainText("Page 1 of 2");
  await expect(page.getByText("First Student")).toHaveCount(0);

  await pager.getByRole("link", { name: "Next page" }).click();
  await expect(page).toHaveURL("/employer/placements?status=waiting&page=2");
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("First Student");
  await expect(pager).toContainText("Showing 26 to 26 of 26");
  await pager.getByRole("link", { name: "Previous page" }).click();
  await expect(page).toHaveURL("/employer/placements?status=waiting");

  // A page past the end goes to the last real page.
  await page.goto("/employer/placements?status=waiting&page=99");
  await expect(rows).toHaveCount(1);
  await expect(pager).toContainText("Page 2 of 2");
});
