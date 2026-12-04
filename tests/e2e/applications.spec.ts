import { expect, test } from "@playwright/test";
import { signIn } from "./support/people";
import {
  alertSaying,
  applicationRow,
  cardCalled,
  listingRow,
  moveToCollege,
  notificationsFor,
  verifiedEmployer,
} from "./support/pipeline";
import {
  acceptOffer,
  applyTo,
  createCollege,
  createStudent,
  placeStudent,
  publishListing,
  setApplicationStatus,
  withdrawApplication,
} from "./support/world";

const COVER_NOTE = "I enjoy practical work.\n\nI have built <b>two</b> circuits & a radio.\n  - soldering\n  - testing";

test("an application from new to shortlisted to an offer the student accepts", async ({ page }) => {
  const employer = await verifiedEmployer("application-flow", "Bright Sparks Engineering Ltd");
  const college = await createCollege("application-flow", { name: "Riverside College" });
  const student = await createStudent(college, "Alex Student");
  const listingId = await publishListing(employer);
  const applicationId = await applyTo(student, listingId, COVER_NOTE);
  await signIn(page, employer.email);

  // The list opens on new applications.
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Applications" }).click();
  await expect(page.getByRole("heading", { name: "Applications", level: 1 })).toBeVisible();
  const tabs = page.getByRole("navigation", { name: "Applications by status" });
  await expect(tabs.getByRole("link")).toHaveText([
    "New (1)",
    "Shortlisted (0)",
    "Offer made (0)",
    "Offer accepted (0)",
    "Not successful (0)",
    "Withdrawn (0)",
    "All (1)",
  ]);
  await expect(tabs.getByRole("link", { name: "New (1)" })).toHaveAttribute("aria-current", "page");
  const row = page.getByRole("table", { name: "Applications" }).locator("tbody tr");
  await expect(row.getByRole("cell")).toHaveText([
    "Alex Student",
    "Electrical engineering placement",
    /^Riverside College\s*Engineering and manufacturing$/,
    /^\d{1,2} [A-Z][a-z]+ \d{4}$/,
    "New",
  ]);

  // The application: who the student is, and their cover note exactly as they wrote it.
  await row.getByRole("link", { name: "Alex Student" }).click();
  await expect(page).toHaveURL(`/employer/applications/${applicationId}`);
  await expect(page.getByRole("heading", { name: "Alex Student", level: 1 })).toBeVisible();
  await expect(page.getByText("Application for Electrical engineering placement")).toBeVisible();
  const about = cardCalled(page, "About the student");
  await expect(about.getByRole("definition")).toHaveText([
    "Alex Student",
    "Riverside College",
    "Engineering and manufacturing",
    "Design and development for engineering and manufacturing",
  ]);
  const coverNote = cardCalled(page, "Cover note").locator("p");
  expect(await coverNote.textContent()).toBe(COVER_NOTE);
  await expect(coverNote.locator("b")).toHaveCount(0);

  // Nothing private about the student is anywhere on the page.
  const everything = await page.locator("body").innerText();
  for (const secret of [student.email, "2009-05-01", "1 May 2009", "01/05/2009", "MK40 1AA"]) {
    expect(everything, `the page must not show ${secret}`).not.toContain(secret);
  }

  // New: shortlist, make an offer or say no.
  const status = cardCalled(page, "Status");
  await expect(status).toContainText("New");
  await expect(status).toContainText("This application is new. The student is waiting to hear from you.");
  await expect(status).toContainText(/Applied on \d{1,2} [A-Z][a-z]+ \d{4} at \d{2}:\d{2}\./);
  await expect(status).not.toContainText("Status last changed");
  await expect(status.getByRole("link", { name: "Make an offer" })).toBeVisible();
  await expect(status.getByRole("link", { name: "Mark as not successful" })).toBeVisible();
  await status.getByRole("button", { name: "Shortlist this application" }).click();
  await expect(page.getByRole("status")).toContainText("You have shortlisted this application. The student has been told.");
  expect(await applicationRow(applicationId)).toMatchObject({ status: "shortlisted" });
  expect(await notificationsFor(student.id, "application_shortlisted")).toEqual({ total: 1, unread: 1 });

  // Shortlisted: make an offer or say no.
  await expect(status).toContainText("Shortlisted");
  await expect(status).toContainText(/Status last changed on \d{1,2} [A-Z][a-z]+ \d{4} at \d{2}:\d{2}\./);
  await expect(status.getByRole("button", { name: "Shortlist this application" })).toHaveCount(0);
  await expect(status.getByRole("link", { name: "Mark as not successful" })).toBeVisible();

  // An offer is confirmed on its own page. Backing out changes nothing.
  await status.getByRole("link", { name: "Make an offer" }).click();
  await expect(page.getByRole("heading", { name: "Make an offer to Alex Student?", level: 1 })).toBeVisible();
  await expect(page.getByText("The student will be told straight away and can accept the offer.")).toBeVisible();
  await expect(page.getByText("1 place on this listing: none filled.")).toBeVisible();
  await page.getByRole("link", { name: "Cancel" }).click();
  await expect(page).toHaveURL(`/employer/applications/${applicationId}`);
  expect(await applicationRow(applicationId)).toMatchObject({ status: "shortlisted" });

  await status.getByRole("link", { name: "Make an offer" }).click();
  await page.getByRole("button", { name: "Make the offer" }).click();
  await expect(page.getByRole("status")).toContainText("You have made an offer. The student has been told.");
  expect(await applicationRow(applicationId)).toMatchObject({ status: "offered" });
  expect(await notificationsFor(student.id, "application_offered")).toEqual({ total: 1, unread: 1 });

  // Offer made: wait for the student, or withdraw the offer.
  await expect(status).toContainText("Offer made");
  await expect(status).toContainText("You have made an offer. Waiting for the student to accept.");
  await expect(status.getByRole("link", { name: "Withdraw the offer" })).toBeVisible();
  await expect(status.getByRole("link", { name: "Make an offer" })).toHaveCount(0);
  await expect(status.getByRole("link", { name: "Mark as not successful" })).toHaveCount(0);
  await expect(cardCalled(page, "Listing")).toContainText("1 place on this listing: none filled, 1 offer waiting for an answer.");

  // The student accepts: there is now a placement to go to, and nothing left to decide.
  const placementId = await acceptOffer(student, applicationId);
  await page.reload();
  await expect(status).toContainText("Offer accepted");
  await expect(status).toContainText("The student has accepted your offer.");
  await expect(status.getByRole("link", { name: "See the placement" })).toHaveAttribute("href", `/employer/placements/${placementId}`);
  await expect(status.getByRole("button")).toHaveCount(0);
  await expect(status.getByRole("link")).toHaveCount(1);
  await expect(cardCalled(page, "Listing")).toContainText("Closed");
  await expect(cardCalled(page, "Listing")).toContainText("1 place on this listing: 1 filled.");
  for (const part of ["offer", "not-successful"]) {
    await page.goto(`/employer/applications/${applicationId}/${part}`);
    await expect(page).toHaveURL(`/employer/applications/${applicationId}`);
  }

  // It has moved to its own tab on the list.
  await page.getByRole("link", { name: "Back to applications" }).click();
  await expect(page.getByText("No applications here")).toBeVisible();
  await tabs.getByRole("link", { name: "Offer accepted (1)" }).click();
  await expect(page).toHaveURL("/employer/applications?status=accepted");
  await expect(row.getByRole("cell").last()).toHaveText("Offer accepted");
});

test("saying an application was not successful needs a reason, which the student sees", async ({ page }) => {
  const employer = await verifiedEmployer("application-no");
  const college = await createCollege("application-no");
  const student = await createStudent(college, "Billie Student");
  const applicationId = await applyTo(student, await publishListing(employer));
  await signIn(page, employer.email);
  await page.goto(`/employer/applications/${applicationId}`);

  await page.getByRole("link", { name: "Mark as not successful" }).click();
  await expect(page.getByRole("heading", { name: "Mark this application as not successful?", level: 1 })).toBeVisible();
  await expect(page.getByText("Billie Student, Electrical engineering placement")).toBeVisible();
  await expect(page.getByText("This cannot be undone.")).toBeVisible();
  await expect(page.getByText("The student will see this reason, so write it for them.")).toBeVisible();

  // No reason, or only spaces, is refused.
  await page.getByRole("button", { name: "Mark as not successful" }).click();
  await expect(alertSaying(page, "There is a problem")).toBeVisible();
  await expect(page.getByText("Give the student a reason")).toBeVisible();
  await page.getByLabel("Reason").fill("   \n  ");
  await page.getByRole("button", { name: "Mark as not successful" }).click();
  await expect(page.getByLabel("Reason")).toHaveValue("");
  await expect(page.getByText("Give the student a reason")).toBeVisible();

  // Too long is refused, and what was typed is kept.
  await page.getByLabel("Reason").fill("x".repeat(1001));
  await page.getByRole("button", { name: "Mark as not successful" }).click();
  await expect(page.getByText("Write a shorter reason, 1,000 characters or fewer")).toBeVisible();
  await expect(page.getByLabel("Reason")).toHaveValue("x".repeat(1001));
  expect(await applicationRow(applicationId)).toMatchObject({ status: "applied", status_reason: null });

  const reason = "Thank you for applying.\nWe needed someone who can start in January.";
  await page.getByLabel("Reason").fill(reason);
  await page.getByRole("button", { name: "Mark as not successful" }).click();
  await expect(page).toHaveURL(`/employer/applications/${applicationId}?notice=application-not-successful`);
  await expect(page.getByRole("status")).toContainText(
    "You have marked this application as not successful. The student has been told, with your reason.",
  );
  expect(await applicationRow(applicationId)).toMatchObject({ status: "rejected", status_reason: reason });
  expect(await notificationsFor(student.id, "application_rejected")).toEqual({ total: 1, unread: 1 });

  // The page shows the reason that was given, and there is nothing more to decide.
  const status = cardCalled(page, "Status");
  await expect(status).toContainText("Not successful");
  await expect(status).toContainText("You told the student this application was not successful.");
  await expect(status).toContainText("The reason you gave the student");
  await expect(status).toContainText("We needed someone who can start in January.");
  await expect(status.getByRole("button")).toHaveCount(0);
  await expect(status.getByRole("link")).toHaveCount(0);
  for (const part of ["offer", "not-successful"]) {
    await page.goto(`/employer/applications/${applicationId}/${part}`);
    await expect(page).toHaveURL(`/employer/applications/${applicationId}`);
  }
});

test("withdrawing an offer before the student accepts it", async ({ page }) => {
  const employer = await verifiedEmployer("application-withdraw-offer");
  const college = await createCollege("application-withdraw-offer");
  const student = await createStudent(college, "Charlie Student");
  const listingId = await publishListing(employer);
  const applicationId = await applyTo(student, listingId);
  await setApplicationStatus(employer, applicationId, "offered");
  await signIn(page, employer.email);
  await page.goto(`/employer/applications/${applicationId}`);

  await page.getByRole("link", { name: "Withdraw the offer" }).click();
  await expect(page.getByRole("heading", { name: "Withdraw this offer?", level: 1 })).toBeVisible();
  await expect(
    page.getByText("The student will be told that the offer has been withdrawn, and will no longer be able to accept it."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Withdraw the offer" }).click();
  await expect(page.getByText("Give the student a reason")).toBeVisible();
  expect(await applicationRow(applicationId)).toMatchObject({ status: "offered" });

  await page.getByLabel("Reason").fill("The role is no longer going ahead. We are sorry.");
  await page.getByRole("button", { name: "Withdraw the offer" }).click();
  await expect(page.getByRole("status")).toContainText("You have withdrawn the offer. The student has been told, with your reason.");
  expect(await applicationRow(applicationId)).toMatchObject({
    status: "rejected",
    status_reason: "The role is no longer going ahead. We are sorry.",
  });

  // The student can no longer accept, and the listing is still open to others.
  await expect(acceptOffer(student, applicationId)).rejects.toThrow("There is no offer to accept on this application.");
  expect(await listingRow(listingId)).toMatchObject({ status: "live" });
});

test("an application that changes while the page is open", async ({ page }) => {
  const employer = await verifiedEmployer("application-stale");
  const college = await createCollege("application-stale");
  const student = await createStudent(college, "Dana Student");
  const listingId = await publishListing(employer, { places: 2 });
  const applicationId = await applyTo(student, listingId);
  await signIn(page, employer.email);

  // The student withdraws while the employer is looking at the application.
  await page.goto(`/employer/applications/${applicationId}`);
  await withdrawApplication(student, applicationId);
  await page.getByRole("button", { name: "Shortlist this application" }).click();
  await expect(alertSaying(page, 'That cannot be done because this application\'s status is now "Withdrawn".')).toBeVisible();
  expect(await applicationRow(applicationId)).toMatchObject({ status: "withdrawn" });

  // Loaded again, the page says what happened and offers nothing.
  await page.reload();
  const status = cardCalled(page, "Status");
  await expect(status).toContainText("Withdrawn");
  await expect(status).toContainText("The student withdrew this application.");
  await expect(status.getByRole("button")).toHaveCount(0);
  await expect(status.getByRole("link")).toHaveCount(0);
  await page.goto("/employer/applications?status=withdrawn");
  await expect(page.getByRole("link", { name: "Withdrawn (1)" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("link", { name: "Dana Student" })).toBeVisible();

  // The same on the offer page: a colleague says no while this page is open.
  const second = await createStudent(college, "Eli Student");
  const secondId = await applyTo(second, listingId);
  await page.goto(`/employer/applications/${secondId}/offer`);
  await setApplicationStatus(employer, secondId, "rejected", "Not this time.");
  await page.getByRole("button", { name: "Make the offer" }).click();
  await expect(alertSaying(page, 'That cannot be done because this application\'s status is now "Not successful".')).toBeVisible();
  expect(await applicationRow(secondId)).toMatchObject({ status: "rejected", status_reason: "Not this time." });
});

test("no offer can be made once every place is filled", async ({ page }) => {
  const employer = await verifiedEmployer("application-full");
  const college = await createCollege("application-full");
  const listingId = await publishListing(employer, { places: 1 });
  const waiting = await createStudent(college, "Frankie Student");
  const waitingId = await applyTo(waiting, listingId);
  await placeStudent({ employer, college, student: await createStudent(college, "Gray Student"), listingId, start: false });
  expect(await listingRow(listingId)).toMatchObject({ status: "closed" });

  await signIn(page, employer.email);
  await page.goto(`/employer/applications/${waitingId}`);
  const status = cardCalled(page, "Status");
  await expect(status).toContainText("The only place is filled. You cannot make an offer on this listing.");
  await expect(status.getByRole("link", { name: "Make an offer" })).toHaveCount(0);
  await expect(status.getByRole("button", { name: "Shortlist this application" })).toBeVisible();
  await expect(status.getByRole("link", { name: "Mark as not successful" })).toBeVisible();
  await page.goto(`/employer/applications/${waitingId}/offer`);
  await expect(page).toHaveURL(`/employer/applications/${waitingId}`);
  expect(await applicationRow(waitingId)).toMatchObject({ status: "applied" });
});

test("a student their college has not confirmed is shown without a college", async ({ page }) => {
  const employer = await verifiedEmployer("application-unconfirmed");
  const college = await createCollege("application-unconfirmed", { name: "Hillside College" });
  const student = await createStudent(college, "Casey Unconfirmed");
  const applicationId = await applyTo(student, await publishListing(employer), "");
  // The student moves to another college, which has not confirmed them yet.
  await moveToCollege(student, await createCollege("application-moved", { name: "Valley College" }), "Casey Unconfirmed");
  await signIn(page, employer.email);

  await page.goto("/employer/applications");
  const row = page.getByRole("row").filter({ hasText: "Casey Unconfirmed" });
  await expect(row.getByRole("cell").nth(2)).toHaveText(/^College not confirmed yet\s*Digital$/);
  await expect(page.getByText("Hillside College")).toHaveCount(0);
  await expect(page.getByText("Valley College")).toHaveCount(0);

  await page.goto(`/employer/applications/${applicationId}`);
  await expect(cardCalled(page, "About the student").getByRole("definition")).toHaveText([
    "Casey Unconfirmed",
    "Not confirmed by a college yet",
    "Digital",
    "Digital software development",
  ]);
  await expect(page.getByText("Hillside College")).toHaveCount(0);
  await expect(page.getByText("Valley College")).toHaveCount(0);
  await expect(cardCalled(page, "Cover note")).toContainText("The student did not write a cover note.");
});
