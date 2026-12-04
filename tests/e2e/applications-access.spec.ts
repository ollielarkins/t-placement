import { expect, test } from "@playwright/test";
import { signIn } from "./support/people";
import {
  alertSaying,
  applicationRow,
  expectPageNotFound,
  expectSentToSignIn,
  setHiddenField,
  sharedAdmin,
  verifiedEmployer,
} from "./support/pipeline";
import { addColleague, applyTo, createCollege, createStudent, publishListing } from "./support/world";

// Who may not see or act on an application. Each form carries the application's id in a
// hidden field, so "someone else's application" is tried by address and by changing that field.

test("another employer cannot see or act on an application", async ({ page }) => {
  const owner = await verifiedEmployer("application-owner", "Owner Engineering Ltd");
  const other = await verifiedEmployer("application-other", "Other Engineering Ltd");
  const college = await createCollege("application-owner");
  const student = await createStudent(college, "Alex Student");
  const ownerListingId = await publishListing(owner, { title: "Owner's placement" });
  const applicationId = await applyTo(student, ownerListingId, "A note for the owner only.");
  const ownApplicationId = await applyTo(student, await publishListing(other, { title: "My own placement" }));
  await signIn(page, other.email);

  for (const path of [
    `/employer/applications/${applicationId}`,
    `/employer/applications/${applicationId}/offer`,
    `/employer/applications/${applicationId}/not-successful`,
    `/employer/applications?listing=${ownerListingId}`,
    "/employer/applications?listing=not-an-id",
    "/employer/applications/not-an-id",
    "/employer/applications/00000000-0000-4000-8000-000000000000",
  ]) {
    await page.goto(path);
    await expectPageNotFound(page);
  }

  // Only this employer's own application is on its list.
  await page.goto("/employer/applications?status=all");
  await expect(page.getByRole("link", { name: "All (1)" })).toBeVisible();
  await expect(page.getByRole("table", { name: "Applications" }).locator("tbody tr")).toHaveCount(1);
  await expect(page.getByText("My own placement")).toBeVisible();
  await expect(page.getByText("Owner's placement")).toHaveCount(0);

  // Shortlist, pointed at the owner's application.
  await page.goto(`/employer/applications/${ownApplicationId}`);
  await setHiddenField(page, "application_id", applicationId);
  await page.getByRole("button", { name: "Shortlist this application" }).click();
  await expect(alertSaying(page, "We could not find that application.")).toBeVisible();

  // An offer, pointed at the owner's application.
  await page.goto(`/employer/applications/${ownApplicationId}/offer`);
  await setHiddenField(page, "application_id", applicationId);
  await page.getByRole("button", { name: "Make the offer" }).click();
  await expect(alertSaying(page, "We could not find that application.")).toBeVisible();

  // Not successful, pointed at the owner's application.
  await page.goto(`/employer/applications/${ownApplicationId}/not-successful`);
  await setHiddenField(page, "application_id", applicationId);
  await page.getByLabel("Reason").fill("Written by the wrong employer.");
  await page.getByRole("button", { name: "Mark as not successful" }).click();
  await expect(alertSaying(page, "We could not find that application.")).toBeVisible();

  // Something that is not an id at all.
  await page.goto(`/employer/applications/${ownApplicationId}`);
  await setHiddenField(page, "application_id", "1 or 1=1");
  await page.getByRole("button", { name: "Shortlist this application" }).click();
  await expect(alertSaying(page, "We could not find that application.")).toBeVisible();

  expect(await applicationRow(applicationId)).toMatchObject({ status: "applied", status_reason: null });
  expect(await applicationRow(ownApplicationId)).toMatchObject({ status: "applied", status_reason: null });
});

test("signed-out visitors are sent to sign in, and a page left open cannot be used", async ({ page, context }) => {
  const employer = await verifiedEmployer("application-signed-out");
  const college = await createCollege("application-signed-out");
  const applicationId = await applyTo(await createStudent(college), await publishListing(employer));
  for (const path of [
    "/employer/applications",
    `/employer/applications/${applicationId}`,
    `/employer/applications/${applicationId}/offer`,
    `/employer/applications/${applicationId}/not-successful`,
  ]) {
    await expectSentToSignIn(page, path);
  }

  await signIn(page, employer.email);
  await page.goto(`/employer/applications/${applicationId}`);
  await context.clearCookies();
  await page.getByRole("button", { name: "Shortlist this application" }).click();
  await expect(page).toHaveURL(/\/sign-in/);

  await signIn(page, employer.email);
  await page.goto(`/employer/applications/${applicationId}/not-successful`);
  await page.getByLabel("Reason").fill("Sent after signing out.");
  await context.clearCookies();
  await page.getByRole("button", { name: "Mark as not successful" }).click();
  await expect(page).toHaveURL(/\/sign-in/);
  expect(await applicationRow(applicationId)).toMatchObject({ status: "applied", status_reason: null });
});

test("the employer's pages are not for the student, their college or T-Placement", async ({ page }) => {
  const employer = await verifiedEmployer("application-not-for");
  const college = await createCollege("application-not-for");
  const student = await createStudent(college);
  const applicationId = await applyTo(student, await publishListing(employer));
  const paths = ["/employer/applications", `/employer/applications/${applicationId}`, `/employer/applications/${applicationId}/offer`];

  // All three can read the application in the database. These pages are still not theirs.
  await signIn(page, student.email);
  for (const path of paths) {
    await page.goto(path);
    await expect(page).toHaveURL("/coming-soon");
  }
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in/);

  await signIn(page, college.staff.email);
  for (const path of paths) {
    await page.goto(path);
    await expect(page).toHaveURL("/coming-soon");
  }
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in/);

  await signIn(page, (await sharedAdmin()).email);
  for (const path of paths) {
    await page.goto(path);
    await expect(page).toHaveURL("/admin");
  }
  expect(await applicationRow(applicationId)).toMatchObject({ status: "applied" });
});

test("any member of the organisation can answer an application", async ({ page }) => {
  const employer = await verifiedEmployer("application-team");
  const colleague = await addColleague(employer, "application-member");
  const college = await createCollege("application-team");
  const applicationId = await applyTo(await createStudent(college, "Alex Student"), await publishListing(employer));
  await signIn(page, colleague.email);

  await page.goto("/employer/applications");
  await page.getByRole("link", { name: "Alex Student" }).click();
  await page.getByRole("button", { name: "Shortlist this application" }).click();
  await expect(page.getByRole("status")).toContainText("You have shortlisted this application.");
  await page.getByRole("link", { name: "Make an offer" }).click();
  await page.getByRole("button", { name: "Make the offer" }).click();
  await expect(page.getByRole("status")).toContainText("You have made an offer.");
  expect(await applicationRow(applicationId)).toMatchObject({ status: "offered" });
});
