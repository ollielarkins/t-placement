import { expect, test } from "@playwright/test";
import { createAccount, signIn } from "./support/people";
import {
  alertSaying,
  expectPageNotFound,
  expectSentToSignIn,
  listingIds,
  listingRow,
  setHiddenField,
  verifiedEmployer,
} from "./support/pipeline";
import { addColleague, createCollege, createListing, createStudent, publishListing } from "./support/world";

// Who may not see or change a listing. The forms carry the listing's id in a hidden field,
// so "another employer's listing" is tried both by address and by changing that field.

test("another employer cannot see or change a listing", async ({ page }) => {
  const owner = await verifiedEmployer("listing-owner", "Owner Engineering Ltd");
  const other = await verifiedEmployer("listing-other", "Other Engineering Ltd");
  const draftId = await createListing(owner, { title: "Owner's draft" });
  const liveId = await publishListing(owner, { title: "Owner's live listing" });
  const ownDraftId = await createListing(other, { title: "My own draft" });
  const ownLiveId = await publishListing(other, { title: "My own live listing" });
  await signIn(page, other.email);

  // None of the owner's pages exist for anyone else. A live listing is one students can
  // read, so the database would hand it to any signed-in person: the pages must not.
  for (const path of [
    `/employer/listings/${draftId}`,
    `/employer/listings/${draftId}/edit`,
    `/employer/listings/${draftId}/delete`,
    `/employer/listings/${liveId}`,
    `/employer/listings/${liveId}/edit`,
    `/employer/listings/${liveId}/close`,
    "/employer/listings/not-an-id",
    "/employer/listings/00000000-0000-4000-8000-000000000000",
  ]) {
    await page.goto(path);
    await expectPageNotFound(page);
  }

  // The owner's listings are not on this employer's list.
  await page.goto("/employer/listings");
  await expect(page.getByRole("link", { name: "My own draft" })).toBeVisible();
  await expect(page.getByRole("link", { name: "All (2)" })).toBeVisible();
  await expect(page.getByText("Owner's")).toHaveCount(0);

  // Pause, pointed at the owner's live listing.
  await page.goto(`/employer/listings/${ownLiveId}`);
  await setHiddenField(page, "listing_id", liveId);
  await page.getByRole("button", { name: "Pause listing" }).click();
  await expect(alertSaying(page, "We could not find that listing. It may have been deleted.")).toBeVisible();

  // Publish, pointed at the owner's draft.
  await page.goto(`/employer/listings/${ownDraftId}`);
  await setHiddenField(page, "listing_id", draftId);
  await page.getByRole("button", { name: "Publish listing" }).click();
  await expect(alertSaying(page, "We could not find that listing.")).toBeVisible();

  // Close, pointed at the owner's live listing.
  await page.goto(`/employer/listings/${ownLiveId}/close`);
  await setHiddenField(page, "listing_id", liveId);
  await page.getByRole("button", { name: "Close listing" }).click();
  await expect(alertSaying(page, "We could not find that listing.")).toBeVisible();

  // Save, pointed at the owner's live listing.
  await page.goto(`/employer/listings/${ownDraftId}/edit`);
  await setHiddenField(page, "listing_id", liveId);
  await page.getByLabel("Title").fill("Taken over");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(alertSaying(page, "We could not find that listing.")).toBeVisible();

  // Delete, pointed at the owner's draft.
  await page.goto(`/employer/listings/${ownDraftId}/delete`);
  await setHiddenField(page, "listing_id", draftId);
  await page.getByRole("button", { name: "Delete draft" }).click();
  await expect(alertSaying(page, "This listing could not be deleted.")).toBeVisible();

  // Something that is not an id at all is refused before the database is asked.
  await page.goto(`/employer/listings/${ownLiveId}`);
  await setHiddenField(page, "listing_id", "' or 1=1 --");
  await page.getByRole("button", { name: "Pause listing" }).click();
  await expect(alertSaying(page, "We could not find that listing.")).toBeVisible();

  // Nothing of the owner's changed, and nothing of this employer's changed by mistake.
  expect(await listingRow(liveId)).toMatchObject({ status: "live", title: "Owner's live listing" });
  expect(await listingRow(draftId)).toMatchObject({ status: "draft", title: "Owner's draft" });
  expect(await listingRow(ownLiveId)).toMatchObject({ status: "live", title: "My own live listing" });
  expect(await listingRow(ownDraftId)).toMatchObject({ status: "draft", title: "My own draft" });
});

test("signed-out visitors are sent to sign in, and a form left open cannot be saved", async ({ page, context }) => {
  const employer = await verifiedEmployer("listing-signed-out");
  const listingId = await createListing(employer);
  for (const path of [
    "/employer/listings",
    "/employer/listings/new",
    `/employer/listings/${listingId}`,
    `/employer/listings/${listingId}/edit`,
    `/employer/listings/${listingId}/close`,
    `/employer/listings/${listingId}/delete`,
  ]) {
    await expectSentToSignIn(page, path);
  }

  // The session ends while the form is open (signed out in another tab, say).
  await signIn(page, employer.email);
  await page.goto("/employer/listings/new");
  await page.getByLabel("Title").fill("Saved after signing out");
  await context.clearCookies();
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page).toHaveURL(/\/sign-in/);
  expect(await listingIds(employer.organisationId)).toEqual([listingId]);

  // The same for a button that changes a listing's status.
  await signIn(page, employer.email);
  await page.goto(`/employer/listings/${listingId}`);
  await context.clearCookies();
  await page.getByRole("button", { name: "Publish listing" }).click();
  await expect(page).toHaveURL(/\/sign-in/);
  expect(await listingRow(listingId)).toMatchObject({ status: "draft" });
});

test("people who are not employers are sent away from the listing pages", async ({ page }) => {
  const employer = await verifiedEmployer("listing-not-for");
  const listingId = await publishListing(employer);

  // A student can read a live listing in the database, but the employer's page is not theirs.
  const college = await createCollege("listing-not-for");
  const student = await createStudent(college);
  await signIn(page, student.email);
  for (const path of ["/employer/listings", "/employer/listings/new", `/employer/listings/${listingId}`, `/employer/listings/${listingId}/edit`]) {
    await page.goto(path);
    await expect(page).toHaveURL("/coming-soon");
  }
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in/);

  // Someone with an account but no organisation is sent to set one up.
  const newcomer = await createAccount("listing-newcomer");
  await signIn(page, newcomer.email);
  for (const path of ["/employer/listings", `/employer/listings/${listingId}`]) {
    await page.goto(path);
    await expect(page).toHaveURL("/get-started");
  }
});

test("any member of the organisation can manage its listings", async ({ page }) => {
  const employer = await verifiedEmployer("listing-team");
  const colleague = await addColleague(employer, "listing-member");
  const listingId = await createListing(employer, { title: "Started by a colleague" });
  await signIn(page, colleague.email);

  await page.goto("/employer/listings");
  await page.getByRole("link", { name: "Started by a colleague" }).click();
  await page.getByRole("link", { name: "Change listing" }).click();
  await expect(page.getByRole("heading", { name: "Change this listing" })).toBeVisible();
  await page.getByLabel("Title").fill("Finished by a member");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("status")).toContainText("Your changes have been saved.");
  await page.getByRole("button", { name: "Publish listing" }).click();
  await expect(page.getByRole("status")).toContainText("Your listing is live. Students can now apply.");
  expect(await listingRow(listingId)).toMatchObject({ status: "live", title: "Finished by a member" });

  await page.goto("/employer/listings/new");
  await page.getByLabel("Title").fill("A member's own draft");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("status")).toContainText("Your listing has been saved as a draft.");
  expect(await listingIds(employer.organisationId)).toHaveLength(2);
});
