import { expect, test, type Page } from "@playwright/test";
import { signIn } from "./support/people";
import {
  alertSaying,
  cardCalled,
  listingRow,
  notificationsFor,
  pausedByTplacement,
  setHiddenField,
  tplacementPauseStands,
  verifiedEmployer,
} from "./support/pipeline";
import { expectNoAccess, removePlatformAdmin, signedInAs, statusSaying } from "./support/trust";
import {
  acceptOffer,
  applyTo,
  createCollege,
  createListing,
  createPlatformAdmin,
  createStudent,
  publishListing,
  setApplicationStatus,
  setListingStatus,
  setPlacementStatus,
} from "./support/world";

// T-Placement pausing one of an employer's listings from the employer's admin page. Once
// T-Placement has paused a listing, only T-Placement can make it live again.

const PAUSED_BY_US =
  "The listing is paused. Only T-Placement can make it live again. Everyone in the organisation has been sent a notification.";
const LIVE_AGAIN = "The listing is live again. Everyone in the organisation has been sent a notification.";

// The listings card on an employer's admin page, and the row of one listing in it.
const listingsCard = (page: Page) => cardCalled(page, "Listings");
const rowOf = (page: Page, title: string) => listingsCard(page).getByRole("row").filter({ hasText: title });

test("T-Placement pauses a listing, the employer cannot make it live again, and T-Placement can", async ({ page, browser }) => {
  const tpAdmin = await createPlatformAdmin("tp-admin-pauses");
  const employer = await verifiedEmployer("paused-by-tplacement");
  const listingId = await publishListing(employer, { title: "Junior CAD technician" });
  const draftId = await createListing(employer, { title: "Another placement" });

  // The employer's page for the listing is open while T-Placement pauses it.
  const employerPage = await signedInAs(browser, employer);
  await employerPage.goto(`/employer/listings/${listingId}`);
  await expect(employerPage.getByRole("button", { name: "Pause listing" })).toBeVisible();

  await signIn(page, tpAdmin.email);
  await page.goto(`/admin/employers/${employer.organisationId}`);
  const card = listingsCard(page);
  await expect(card).toContainText("A listing you pause here stays paused until T-Placement makes it live again: the employer cannot.");
  // Drafts are not listed: students cannot see them.
  await expect(rowOf(page, "Another placement")).toHaveCount(0);
  const row = rowOf(page, "Junior CAD technician");
  await expect(row.getByText("Live", { exact: true })).toBeVisible();
  await row.getByRole("button", { name: "Pause listing" }).click();
  await expect(page).toHaveURL(`/admin/employers/${employer.organisationId}?notice=listing-paused#listings`);
  await expect(statusSaying(page, PAUSED_BY_US)).toBeVisible();
  await expect(row.getByText("Paused by T-Placement", { exact: true })).toBeVisible();
  await expect(row.getByRole("button")).toHaveText([/^Make live again/]);
  expect(await listingRow(listingId)).toMatchObject({ status: "paused" });
  expect(await pausedByTplacement(listingId)).toBe(true);
  expect(await notificationsFor(employer.id, "listing_paused")).toEqual({ total: 1, unread: 1 });

  // The employer sees who paused it and cannot publish it again, on the page or the list.
  await employerPage.reload();
  const status = cardCalled(employerPage, "Status");
  await expect(status.getByText("Paused by T-Placement", { exact: true })).toBeVisible();
  await expect(status).toContainText("T-Placement has paused this listing, so nobody can apply. Only T-Placement can make it live again.");
  await expect(status.getByRole("link", { name: "contact@tplacement.co.uk" })).toHaveAttribute("href", "mailto:contact@tplacement.co.uk");
  await expect(employerPage.getByRole("heading", { name: "Before you can publish again" })).toHaveCount(0);
  await expect(employerPage.getByRole("button", { name: /^Publish listing/ })).toHaveCount(0);
  await expect(employerPage.getByRole("button", { name: "Pause listing" })).toHaveCount(0);
  await expect(employerPage.getByRole("link", { name: "Close listing" })).toBeVisible();
  await employerPage.goto("/employer/listings");
  await expect(employerPage.getByRole("row").filter({ hasText: "Junior CAD technician" })).toContainText("Paused by T-Placement");

  // A form pointed at it anyway gets the database's answer, and nothing changes.
  await employerPage.goto(`/employer/listings/${draftId}`);
  await setHiddenField(employerPage, "listing_id", listingId);
  await employerPage.getByRole("button", { name: "Publish listing" }).click();
  await expect(alertSaying(employerPage, "T-Placement has paused this listing. Contact T-Placement to make it live again.")).toBeVisible();
  expect(await listingRow(listingId)).toMatchObject({ status: "paused" });

  // T-Placement makes it live again, and the employer is told.
  await row.getByRole("button", { name: "Make live again" }).click();
  await expect(statusSaying(page, LIVE_AGAIN)).toBeVisible();
  await expect(row.getByText("Live", { exact: true })).toBeVisible();
  await expect(row.getByRole("button")).toHaveText([/^Pause listing/]);
  expect(await listingRow(listingId)).toMatchObject({ status: "live" });
  expect(await pausedByTplacement(listingId)).toBe(false);
  expect(await notificationsFor(employer.id, "listing_pause_lifted")).toEqual({ total: 1, unread: 1 });
  await employerPage.goto("/notifications");
  await expect(employerPage.getByText("T-Placement has made your listing “Junior CAD technician” live again.")).toBeVisible();
  await employerPage.goto(`/employer/listings/${listingId}`);
  await expect(employerPage.getByText("Students can see this listing and apply.")).toBeVisible();
  await expect(employerPage.getByRole("button", { name: "Pause listing" })).toBeVisible();

  // Paused by T-Placement again, the employer can still close it for good. It then leaves
  // the admin page, which lists only live and paused listings.
  await row.getByRole("button", { name: "Pause listing" }).click();
  await expect(row.getByText("Paused by T-Placement", { exact: true })).toBeVisible();
  await employerPage.reload();
  await employerPage.getByRole("link", { name: "Close listing" }).click();
  await employerPage.getByRole("button", { name: "Close listing" }).click();
  await expect(employerPage.getByRole("status")).toContainText("Your listing is closed. Nobody else can apply.");
  expect(await listingRow(listingId)).toMatchObject({ status: "closed" });
  expect(await pausedByTplacement(listingId)).toBe(false);
  await page.goto(`/admin/employers/${employer.organisationId}`);
  await expect(listingsCard(page)).toContainText("This employer has no live or paused listings.");
  await employerPage.context().close();
});

test("T-Placement can hold a listing the employer paused, and a button pressed twice changes nothing more", async ({
  page,
  browser,
}) => {
  const tpAdmin = await createPlatformAdmin("tp-admin-holds");
  const employer = await verifiedEmployer("held-by-tplacement");
  const listingId = await publishListing(employer, { title: "Site surveying assistant" });
  await setListingStatus(employer, listingId, "paused");

  await signIn(page, tpAdmin.email);
  await page.goto(`/admin/employers/${employer.organisationId}`);
  const row = rowOf(page, "Site surveying assistant");
  await expect(row.getByText("Paused", { exact: true })).toBeVisible();
  await expect(row.getByRole("button")).toHaveText([/^Hold it paused/]);

  // A second admin has the same page open.
  const otherAdmin = await signedInAs(browser, await createPlatformAdmin("tp-admin-holds-too"));
  await otherAdmin.goto(`/admin/employers/${employer.organisationId}`);

  await row.getByRole("button", { name: "Hold it paused" }).click();
  await expect(statusSaying(page, PAUSED_BY_US)).toBeVisible();
  await expect(row.getByText("Paused by T-Placement", { exact: true })).toBeVisible();
  expect(await pausedByTplacement(listingId)).toBe(true);
  expect(await notificationsFor(employer.id, "listing_paused")).toEqual({ total: 1, unread: 1 });

  // The other admin presses the same button on the page they had open: it is already done.
  await rowOf(otherAdmin, "Site surveying assistant").getByRole("button", { name: "Hold it paused" }).click();
  await expect(statusSaying(otherAdmin, PAUSED_BY_US)).toBeVisible();
  expect(await notificationsFor(employer.id, "listing_paused")).toEqual({ total: 1, unread: 1 });
  await otherAdmin.context().close();

  // The employer can no longer make it live.
  const employerPage = await signedInAs(browser, employer);
  await employerPage.goto(`/employer/listings/${listingId}`);
  await expect(employerPage.getByRole("button", { name: /^Publish listing/ })).toHaveCount(0);
  await expect(cardCalled(employerPage, "Status").getByText("Paused by T-Placement", { exact: true })).toBeVisible();
  await employerPage.context().close();
});

test("T-Placement's pause outlasts the listing filling up, so a place that comes free is not the employer's to fill", async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  const tpAdmin = await createPlatformAdmin("tp-admin-full");
  const employer = await verifiedEmployer("paused-then-full");
  const college = await createCollege("paused-then-full");
  const listingId = await publishListing(employer, { title: "Junior site engineer", places: 2 });
  const draftId = await createListing(employer, { title: "Another placement" });
  // A student takes one of the two places; their college has not approved it yet.
  const student = await createStudent(college, "Alex Student");
  const applicationId = await applyTo(student, listingId);
  await setApplicationStatus(employer, applicationId, "offered");
  const placementId = await acceptOffer(student, applicationId);

  await signIn(page, tpAdmin.email);
  await page.goto(`/admin/employers/${employer.organisationId}`);
  await rowOf(page, "Junior site engineer").getByRole("button", { name: "Pause listing" }).click();
  await expect(statusSaying(page, PAUSED_BY_US)).toBeVisible();

  // The employer lowers the places to the one already taken. Every place is taken, so the
  // listing closes, and T-Placement's pause stands.
  const employerPage = await signedInAs(browser, employer);
  await employerPage.goto(`/employer/listings/${listingId}/edit`);
  await employerPage.getByLabel("Number of places").fill("1");
  await employerPage.getByRole("button", { name: "Save changes" }).click();
  await expect(employerPage.getByRole("status")).toContainText("Your changes have been saved.");
  expect(await listingRow(listingId)).toMatchObject({ places: 1, status: "closed", closed_because_full: true });
  expect(await tplacementPauseStands(listingId)).toBe(true);
  expect(await pausedByTplacement(listingId)).toBe(false);
  const status = cardCalled(employerPage, "Status");
  await expect(status).toContainText("The only place is filled.");
  await expect(status).toContainText(
    "Every place is taken, so nobody else can apply. T-Placement paused this listing, so if a student gives up their place, it stays paused until T-Placement makes it live again.",
  );
  await expect(status.getByRole("link", { name: "contact@tplacement.co.uk" })).toBeVisible();

  // The student gives up the place. The listing comes back paused, and still by T-Placement.
  await setPlacementStatus(student, placementId, "cancelled");
  expect(await listingRow(listingId)).toMatchObject({ status: "paused", closed_because_full: false });
  expect(await pausedByTplacement(listingId)).toBe(true);
  expect(await notificationsFor(employer.id, "listing_reopened")).toEqual({ total: 1, unread: 1 });
  await employerPage.reload();
  await expect(status.getByText("Paused by T-Placement", { exact: true })).toBeVisible();
  await expect(status).toContainText("T-Placement has paused this listing, so nobody can apply. Only T-Placement can make it live again.");
  await expect(employerPage.getByRole("button", { name: /^Publish listing/ })).toHaveCount(0);
  await employerPage.goto("/notifications");
  await expect(employerPage.getByText("A place has come free on your listing “Junior site engineer”. It is paused.")).toBeVisible();

  // A form pointed at it anyway gets the database's answer, and nothing changes.
  await employerPage.goto(`/employer/listings/${draftId}`);
  await setHiddenField(employerPage, "listing_id", listingId);
  await employerPage.getByRole("button", { name: "Publish listing" }).click();
  await expect(alertSaying(employerPage, "T-Placement has paused this listing. Contact T-Placement to make it live again.")).toBeVisible();
  expect(await listingRow(listingId)).toMatchObject({ status: "paused" });
  await employerPage.context().close();

  // T-Placement makes it live again, and the employer is told.
  await page.reload();
  await rowOf(page, "Junior site engineer").getByRole("button", { name: "Make live again" }).click();
  await expect(statusSaying(page, LIVE_AGAIN)).toBeVisible();
  expect(await listingRow(listingId)).toMatchObject({ status: "live" });
  expect(await tplacementPauseStands(listingId)).toBe(false);
  expect(await notificationsFor(employer.id, "listing_pause_lifted")).toEqual({ total: 1, unread: 1 });
});

test("an admin's listing form cannot reach another employer's listing, and only an admin can use it", async ({ page }) => {
  const tpAdmin = await createPlatformAdmin("tp-admin-mixes");
  const employer = await verifiedEmployer("pause-form-mine");
  const other = await verifiedEmployer("pause-form-other");
  const mine = await publishListing(employer, { title: "Mechanical fitter" });
  const otherListing = await publishListing(other, { title: "Other employer's placement" });

  await signIn(page, tpAdmin.email);
  await page.goto(`/admin/employers/${employer.organisationId}`);
  const row = rowOf(page, "Mechanical fitter");
  await row.locator('input[type="hidden"][name="listing_id"]').evaluate((input, next) => {
    (input as HTMLInputElement).value = next;
  }, otherListing);
  await row.getByRole("button", { name: "Pause listing" }).click();
  await expect(alertSaying(page, "Listing not found.")).toBeVisible();
  expect(await listingRow(otherListing)).toMatchObject({ status: "live" });
  expect(await pausedByTplacement(otherListing)).toBe(false);

  // Someone who stops being an admin while the page is open is turned away when they press.
  await page.reload();
  await removePlatformAdmin(tpAdmin);
  await rowOf(page, "Mechanical fitter").getByRole("button", { name: "Pause listing" }).click();
  await expectNoAccess(page);
  expect(await listingRow(mine)).toMatchObject({ status: "live" });
  expect(await pausedByTplacement(mine)).toBe(false);

  // And the employer itself is not let in.
  await page.context().clearCookies();
  await signIn(page, employer.email);
  await page.goto(`/admin/employers/${employer.organisationId}`);
  await expectNoAccess(page);
});
