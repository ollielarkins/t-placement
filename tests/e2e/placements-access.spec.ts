import { expect, test } from "@playwright/test";
import { signIn } from "./support/people";
import {
  alertSaying,
  cardCalled,
  expectPageNotFound,
  expectSentToSignIn,
  hoursRow,
  messagesOn,
  placementRow,
  setHiddenField,
  sharedAdmin,
  verifiedEmployer,
} from "./support/pipeline";
import {
  addColleague,
  createCollege,
  createStudent,
  logHours,
  placeStudent,
  publishListing,
  setPlacementStatus,
  threadFor,
} from "./support/world";

// Who may not see or act on a placement. Each form carries the placement's id in a hidden
// field, so "someone else's placement" is tried by address and by changing that field.

const NOT_FOUND = "We could not find that placement.";

test("another employer cannot see or change a placement, its hours or its messages", async ({ page }) => {
  test.setTimeout(90_000);
  const owner = await verifiedEmployer("placement-owner", "Owner Engineering Ltd");
  const other = await verifiedEmployer("placement-other", "Other Engineering Ltd");
  const college = await createCollege("placement-owner");
  const alex = await createStudent(college, "Alex Student");
  const billie = await createStudent(college, "Billie Student");
  const casey = await createStudent(college, "Casey Student");
  // The owner's placements: one approved and one in progress, with hours waiting.
  const ownerListing = await publishListing(owner, { title: "Owner's placement", places: 2 });
  const ownerApproved = await placeStudent({ employer: owner, college, student: alex, listingId: ownerListing, start: false });
  const ownerRunning = await placeStudent({ employer: owner, college, student: billie, listingId: ownerListing });
  const ownerHours = await logHours(billie, ownerRunning.placementId, { hours: 7 });
  const ownerThread = await threadFor({ placementId: ownerRunning.placementId });
  // The other employer's own: one approved and one in progress, with hours waiting.
  const ownListing = await publishListing(other, { title: "My own placement", places: 2, hours_total: 7 });
  const ownApproved = await placeStudent({ employer: other, college, student: casey, listingId: ownListing, start: false });
  const dana = await createStudent(college, "Dana Student");
  const ownRunning = await placeStudent({ employer: other, college, student: dana, listingId: ownListing });
  const ownHours = await logHours(dana, ownRunning.placementId, { hours: 7 });
  await signIn(page, other.email);

  for (const path of [
    `/employer/placements/${ownerRunning.placementId}`,
    `/employer/placements/${ownerRunning.placementId}/pause`,
    `/employer/placements/${ownerRunning.placementId}/end-early`,
    `/employer/placements/${ownerRunning.placementId}/complete`,
    `/employer/placements/${ownerRunning.placementId}/report`,
    `/employer/placements/${ownerRunning.placementId}/hours/${ownerHours}/query`,
    // The owner's hours under this employer's own placement, and the other way round.
    `/employer/placements/${ownRunning.placementId}/hours/${ownerHours}/query`,
    `/employer/placements/${ownerRunning.placementId}/hours/${ownHours}/query`,
    `/employer/placements/${ownRunning.placementId}/hours/not-an-id/query`,
    `/employer/placements/${ownerApproved.placementId}`,
    "/employer/placements/not-an-id",
    "/employer/placements/not-an-id/report",
    "/employer/placements/00000000-0000-4000-8000-000000000000",
  ]) {
    await page.goto(path);
    await expectPageNotFound(page);
  }

  // Only this employer's own placements are on its list.
  await page.goto("/employer/placements");
  await expect(page.getByRole("link", { name: "Current (2)" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Hours to confirm (1)" })).toBeVisible();
  const rows = page.getByRole("table", { name: "Placements" }).locator("tbody tr");
  await expect(rows).toHaveCount(2);
  await expect(page.getByText("Owner's placement")).toHaveCount(0);
  await expect(page.getByText("Alex Student")).toHaveCount(0);
  await expect(page.getByText("Billie Student")).toHaveCount(0);

  // "Confirm the placement has started", pointed at the owner's approved placement.
  await page.goto(`/employer/placements/${ownApproved.placementId}`);
  await setHiddenField(page, "placement_id", ownerApproved.placementId);
  await page.getByRole("button", { name: "Confirm the placement has started" }).click();
  await expect(alertSaying(page, NOT_FOUND)).toBeVisible();

  // Pause, pointed at the owner's placement that is in progress.
  await page.goto(`/employer/placements/${ownRunning.placementId}/pause`);
  await setHiddenField(page, "placement_id", ownerRunning.placementId);
  await page.getByLabel("Reason for the pause").fill("Written by the wrong employer.");
  await page.getByRole("button", { name: "Pause the placement" }).click();
  await expect(alertSaying(page, NOT_FOUND)).toBeVisible();

  // End early.
  await page.goto(`/employer/placements/${ownRunning.placementId}/end-early`);
  await setHiddenField(page, "placement_id", ownerRunning.placementId);
  await page.getByLabel("Reason for ending early").fill("Written by the wrong employer.");
  await page.getByRole("button", { name: "End the placement early" }).click();
  await expect(alertSaying(page, NOT_FOUND)).toBeVisible();

  // Confirm hours: the owner's day under this employer's own placement finds nothing,
  // and the owner's placement itself is "not found".
  await page.goto(`/employer/placements/${ownRunning.placementId}`);
  const hours = cardCalled(page, /^Hours$/);
  await setHiddenField(page, "entry", `${ownerHours}:7`);
  await hours.getByRole("button", { name: /^Confirm 7 hours for/ }).click();
  await expect(alertSaying(page, "We could not find those hours. Go back to the placement and try again.")).toBeVisible();
  await page.goto(`/employer/placements/${ownRunning.placementId}`);
  await setHiddenField(page, "placement_id", ownerRunning.placementId);
  await setHiddenField(page, "entry", `${ownerHours}:7`);
  await hours.getByRole("button", { name: /^Confirm 7 hours for/ }).click();
  await expect(alertSaying(page, NOT_FOUND)).toBeVisible();

  // Query hours, the same two ways.
  await page.goto(`/employer/placements/${ownRunning.placementId}/hours/${ownHours}/query`);
  await setHiddenField(page, "entry", `${ownerHours}:7`);
  await page.getByLabel("What needs checking?").fill("Written by the wrong employer.");
  await page.getByRole("button", { name: "Query these hours" }).click();
  await expect(alertSaying(page, "We could not find those hours. Go back to the placement and try again.")).toBeVisible();
  await page.goto(`/employer/placements/${ownRunning.placementId}/hours/${ownHours}/query`);
  await setHiddenField(page, "placement_id", ownerRunning.placementId);
  await setHiddenField(page, "entry", `${ownerHours}:7`);
  await page.getByLabel("What needs checking?").fill("Written by the wrong employer.");
  await page.getByRole("button", { name: "Query these hours" }).click();
  await expect(alertSaying(page, NOT_FOUND)).toBeVisible();

  // A message, pointed at the thread of the owner's placement.
  await page.goto(`/employer/placements/${ownRunning.placementId}`);
  const thread = cardCalled(page, /^Messages with/);
  await setHiddenField(page, "thread_id", ownerThread);
  await thread.getByLabel("Your message").fill("Written into the wrong thread.");
  await thread.getByRole("button", { name: "Send message" }).click();
  await expect(alertSaying(page, "We could not find that conversation.")).toBeVisible();

  // Something that is not an id at all.
  await page.goto(`/employer/placements/${ownApproved.placementId}`);
  await setHiddenField(page, "placement_id", "1 or 1=1");
  await page.getByRole("button", { name: "Confirm the placement has started" }).click();
  await expect(alertSaying(page, NOT_FOUND)).toBeVisible();

  // Mark as complete: this employer's own placement has its hours; the owner's is asked for.
  await page.goto(`/employer/placements/${ownRunning.placementId}`);
  await hours.getByRole("button", { name: /^Confirm 7 hours for/ }).click();
  await expect(hours.getByText("7 of 7 hours confirmed")).toBeVisible();
  await page.goto(`/employer/placements/${ownRunning.placementId}/complete`);
  await setHiddenField(page, "placement_id", ownerRunning.placementId);
  await page.getByRole("button", { name: "Mark as complete" }).click();
  await expect(alertSaying(page, NOT_FOUND)).toBeVisible();

  // Nothing of the owner's has changed, and nothing of this employer's own by mistake.
  expect(await placementRow(ownerApproved.placementId)).toMatchObject({ status: "approved", status_reason: null });
  expect(await placementRow(ownerRunning.placementId)).toMatchObject({ status: "in_progress", status_reason: null });
  expect(await hoursRow(ownerHours)).toMatchObject({ status: "submitted", reviewed_by: null, review_note: null });
  expect(await messagesOn(ownerThread)).toEqual([]);
  expect(await placementRow(ownApproved.placementId)).toMatchObject({ status: "approved" });
  expect(await placementRow(ownRunning.placementId)).toMatchObject({ status: "in_progress", status_reason: null });
  expect(await hoursRow(ownHours)).toMatchObject({ status: "confirmed", reviewed_by: other.id });
});

test("signed-out visitors are sent to sign in, and a page left open cannot be used", async ({ page, context }) => {
  const employer = await verifiedEmployer("placement-signed-out");
  const college = await createCollege("placement-signed-out");
  const student = await createStudent(college);
  const { placementId } = await placeStudent({ employer, college, student });
  const entry = await logHours(student, placementId);
  for (const path of [
    "/employer/placements",
    `/employer/placements/${placementId}`,
    `/employer/placements/${placementId}/pause`,
    `/employer/placements/${placementId}/end-early`,
    `/employer/placements/${placementId}/complete`,
    `/employer/placements/${placementId}/report`,
    `/employer/placements/${placementId}/hours/${entry}/query`,
  ]) {
    await expectSentToSignIn(page, path);
  }

  // A button on a page that was open when the session ended.
  await signIn(page, employer.email);
  await page.goto(`/employer/placements/${placementId}`);
  await context.clearCookies();
  await cardCalled(page, /^Hours$/).getByRole("button", { name: /^Confirm 7 hours for/ }).click();
  await expect(page).toHaveURL(/\/sign-in/);

  await signIn(page, employer.email);
  await page.goto(`/employer/placements/${placementId}/pause`);
  await page.getByLabel("Reason for the pause").fill("Sent after signing out.");
  await context.clearCookies();
  await page.getByRole("button", { name: "Pause the placement" }).click();
  await expect(page).toHaveURL(/\/sign-in/);

  await signIn(page, employer.email);
  await page.goto(`/employer/placements/${placementId}/hours/${entry}/query`);
  await page.getByLabel("What needs checking?").fill("Sent after signing out.");
  await context.clearCookies();
  await page.getByRole("button", { name: "Query these hours" }).click();
  await expect(page).toHaveURL(/\/sign-in/);

  expect(await placementRow(placementId)).toMatchObject({ status: "in_progress", status_reason: null });
  expect(await hoursRow(entry)).toMatchObject({ status: "submitted", reviewed_by: null });
});

test("the employer's placement pages are not for the student, their college or T-Placement", async ({ page }) => {
  const employer = await verifiedEmployer("placement-not-for");
  const college = await createCollege("placement-not-for");
  const student = await createStudent(college);
  const { placementId } = await placeStudent({ employer, college, student });
  const paths = [
    "/employer/placements",
    `/employer/placements/${placementId}`,
    `/employer/placements/${placementId}/pause`,
    `/employer/placements/${placementId}/report`,
  ];

  // All three can read the placement in the database. These pages are still not theirs.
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
  expect(await placementRow(placementId)).toMatchObject({ status: "in_progress" });
});

test("any member of the organisation can run a placement", async ({ page }) => {
  const employer = await verifiedEmployer("placement-team");
  const colleague = await addColleague(employer, "placement-member");
  const college = await createCollege("placement-team");
  const student = await createStudent(college, "Alex Student");
  const { placementId } = await placeStudent({ employer, college, student, start: false });
  await signIn(page, colleague.email);

  await page.goto("/employer/placements?status=ready-to-start");
  await page.getByRole("link", { name: "Alex Student" }).click();
  await page.getByRole("button", { name: "Confirm the placement has started" }).click();
  await expect(page.getByRole("status")).toContainText("The placement has started.");
  const entry = await logHours(student, placementId, { hours: 5 });
  await page.reload();
  await cardCalled(page, /^Hours$/).getByRole("button", { name: /^Confirm 5 hours for/ }).click();
  await expect(cardCalled(page, /^Hours$/).getByRole("status")).toContainText("You confirmed 5 hours for");
  expect(await hoursRow(entry)).toMatchObject({ status: "confirmed", reviewed_by: colleague.id });

  await page.getByRole("link", { name: "Pause the placement" }).click();
  await page.getByLabel("Reason for the pause").fill("Stock take this week.");
  await page.getByRole("button", { name: "Pause the placement" }).click();
  await expect(page.getByRole("status")).toContainText("The placement is paused.");
  expect(await placementRow(placementId)).toMatchObject({ status: "paused", status_reason: "Stock take this week." });
});

test("a button does only what it said, even when the placement has moved on", async ({ page }) => {
  const employer = await verifiedEmployer("placement-stale");
  const colleague = await addColleague(employer, "placement-stale-colleague");
  const college = await createCollege("placement-stale");
  const student = await createStudent(college, "Alex Student");
  const { placementId } = await placeStudent({ employer, college, student, start: false });
  await signIn(page, employer.email);

  // The page shows "Confirm the placement has started". Meanwhile a colleague starts the
  // placement and pauses it. The button must not now resume it.
  await page.goto(`/employer/placements/${placementId}`);
  await setPlacementStatus(colleague, placementId, "in_progress");
  await setPlacementStatus(colleague, placementId, "paused", "Paused by a colleague.");
  await page.getByRole("button", { name: "Confirm the placement has started" }).click();
  await expect(alertSaying(page, 'That cannot be done because this placement\'s status is now "Paused".')).toBeVisible();
  expect(await placementRow(placementId)).toMatchObject({ status: "paused", status_reason: "Paused by a colleague." });
});
