import { expect, test } from "@playwright/test";
import { signIn } from "./support/people";
import {
  alertSaying,
  cardCalled,
  listingRow,
  pausedByTplacement,
  setHiddenField,
  tplacementPauseStands,
  verifiedEmployer,
} from "./support/pipeline";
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

// With JavaScript switched off (see playwright.config.ts).

test("with no JavaScript, a listing T-Placement paused stays T-Placement's to make live after it fills up", async ({ page }) => {
  test.setTimeout(90_000);
  const tpAdmin = await createPlatformAdmin("nojs-tp-full");
  const employer = await verifiedEmployer("nojs-paused-then-full");
  const college = await createCollege("nojs-paused-then-full");
  const listingId = await publishListing(employer, { title: "Junior site engineer", places: 2 });
  const draftId = await createListing(employer, { title: "Another placement" });
  const student = await createStudent(college, "Alex Student");
  const applicationId = await applyTo(student, listingId);
  await setApplicationStatus(employer, applicationId, "offered");
  const placementId = await acceptOffer(student, applicationId);
  await setListingStatus(tpAdmin, listingId, "paused");

  // Down to the one place taken: the listing closes as full, and T-Placement's pause stands.
  await signIn(page, employer.email);
  await page.goto(`/employer/listings/${listingId}/edit`);
  await page.getByLabel("Number of places").fill("1");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("status")).toContainText("Your changes have been saved.");
  await expect(cardCalled(page, "Status")).toContainText(
    "T-Placement paused this listing, so if a student gives up their place, it stays paused until T-Placement makes it live again.",
  );
  expect(await listingRow(listingId)).toMatchObject({ status: "closed", closed_because_full: true });
  expect(await tplacementPauseStands(listingId)).toBe(true);

  // A place comes free: paused by T-Placement, with nothing for the employer to publish.
  await setPlacementStatus(student, placementId, "cancelled");
  await page.reload();
  await expect(cardCalled(page, "Status").getByText("Paused by T-Placement", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Publish listing/ })).toHaveCount(0);
  expect(await pausedByTplacement(listingId)).toBe(true);

  // A form pointed at it anyway gets the database's answer, and nothing changes.
  await page.goto(`/employer/listings/${draftId}`);
  await setHiddenField(page, "listing_id", listingId);
  await page.getByRole("button", { name: "Publish listing" }).click();
  await expect(alertSaying(page, "T-Placement has paused this listing. Contact T-Placement to make it live again.")).toBeVisible();
  expect(await listingRow(listingId)).toMatchObject({ status: "paused" });
});
