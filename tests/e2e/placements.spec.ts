import { expect, test, type Page } from "@playwright/test";
import { signIn } from "./support/people";
import {
  alertSaying,
  cardCalled,
  hoursRow,
  logSelfFoundPlacement,
  longDate,
  messagesOn,
  notificationsFor,
  placementRow,
  reviewHours,
  setHiddenField,
  verifiedEmployer,
} from "./support/pipeline";
import {
  acceptOffer,
  applyTo,
  approvedDaysAgo,
  createCollege,
  createStudent,
  decidePlacement,
  logHours,
  placeStudent,
  publishListing,
  sendMessage,
  setApplicationStatus,
  setPlacementStatus,
  threadFor,
} from "./support/world";

// A placement from the student accepting an offer to the end, as the employer sees it.

const statusCard = (page: Page) => cardCalled(page, /^Status$/);
const hoursCard = (page: Page) => cardCalled(page, /^Hours$/);
const aboutCard = (page: Page) => cardCalled(page, "About the placement");

test("a placement from the college's approval to complete", async ({ page }) => {
  const employer = await verifiedEmployer("placement-story");
  const college = await createCollege("placement-story", { name: "Bedford Test College" });
  const student = await createStudent(college, "Alex Student");
  const listingId = await publishListing(employer, { title: "Electrical engineering placement", hours_total: 14 });
  const applicationId = await applyTo(student, listingId);
  await setApplicationStatus(employer, applicationId, "offered");
  const placementId = await acceptOffer(student, applicationId);
  await signIn(page, employer.email);

  // Waiting for the college: nothing for the employer to do yet.
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Placements" }).click();
  await expect(page.getByRole("heading", { name: "Placements", level: 1 })).toBeVisible();
  await expect(page.getByText("No placement is approved, in progress or paused at the moment.")).toBeVisible();
  await page.getByRole("link", { name: "Waiting for the college (1)" }).click();
  await page.getByRole("link", { name: "Alex Student" }).click();
  await expect(page).toHaveURL(`/employer/placements/${placementId}`);
  await expect(page.getByRole("heading", { name: "Alex Student", level: 1 })).toBeVisible();
  await expect(page).toHaveTitle(/^Placement/);
  await expect(page.getByText("Placement: Electrical engineering placement")).toBeVisible();

  const about = aboutCard(page);
  await expect(about.getByText("Bedford Test College")).toBeVisible();
  await expect(about.getByText("Engineering and manufacturing", { exact: true })).toBeVisible();
  await expect(about.getByText("Design and development for engineering and manufacturing")).toBeVisible();
  await expect(about.getByText("14 hours", { exact: true })).toBeVisible();
  await expect(about.getByText("Through one of your listings")).toBeVisible();
  await expect(about.getByRole("link", { name: "Electrical engineering placement" })).toHaveAttribute(
    "href",
    `/employer/listings/${listingId}`,
  );
  await expect(about.getByRole("link", { name: "See the student's application" })).toHaveAttribute(
    "href",
    `/employer/applications/${applicationId}`,
  );

  const status = statusCard(page);
  await expect(status.getByText("Waiting for the college", { exact: true })).toBeVisible();
  await expect(status.getByText("Their college has to approve the placement before it can start.")).toBeVisible();
  await expect(status.getByRole("button")).toHaveCount(0);
  await expect(status.getByRole("link")).toHaveCount(0);
  await expect(hoursCard(page).getByText("0 of 14 hours confirmed")).toBeVisible();
  await expect(
    hoursCard(page).getByText("The student can log hours once their college has approved the placement and it has started."),
  ).toBeVisible();

  // The college approves it. The employer confirms the student has started.
  await decidePlacement(college, placementId);
  await approvedDaysAgo(placementId, 30);
  await page.reload();
  await expect(status.getByText("Approved, not started", { exact: true })).toBeVisible();
  await expect(status.getByText(/^Approved by the college on \d{1,2} [A-Z][a-z]+ \d{4} at \d{2}:\d{2}\.$/)).toBeVisible();
  await expect(hoursCard(page).getByText("The student can log hours once you confirm the placement has started.")).toBeVisible();
  await status.getByRole("button", { name: "Confirm the placement has started" }).click();
  await expect(page).toHaveURL(`/employer/placements/${placementId}?notice=placement-started`);
  await expect(page.getByRole("status")).toContainText("The placement has started. The student and their college have been told.");
  await expect(status.getByText("In progress", { exact: true })).toBeVisible();
  expect(await placementRow(placementId)).toMatchObject({ status: "in_progress" });
  expect(await notificationsFor(student.id, "placement_in_progress")).toEqual({ total: 1, unread: 1 });
  expect(await notificationsFor(college.staff.id, "placement_in_progress")).toEqual({ total: 1, unread: 1 });

  // Not enough hours yet, so it cannot be marked as complete.
  await expect(hoursCard(page).getByText("The student has not logged any hours yet.")).toBeVisible();
  await expect(
    status.getByText("14 more hours need to be confirmed before this placement can be marked as complete."),
  ).toBeVisible();
  await expect(status.getByRole("link", { name: "Mark as complete" })).toHaveCount(0);

  // The student logs two days. The employer confirms them one at a time.
  const first = await logHours(student, placementId, { hours: 7, daysAgo: 2, note: "Wired a control panel with Sam." });
  const second = await logHours(student, placementId, { hours: 7, daysAgo: 1 });
  const firstDay = longDate((await hoursRow(first))?.work_date as string);
  const secondDay = longDate((await hoursRow(second))?.work_date as string);
  await page.reload();
  const hours = hoursCard(page);
  await expect(hours.getByText("14 hours over 2 days waiting for you to confirm.")).toBeVisible();
  const waiting = hours.getByRole("table", { name: "Hours waiting for you to confirm" });
  await expect(waiting.locator("tbody tr")).toHaveCount(2);
  await expect(waiting.locator("tbody tr").first()).toContainText(firstDay);
  await expect(waiting.locator("tbody tr").first()).toContainText("Wired a control panel with Sam.");
  await expect(waiting.locator("tbody tr").first()).toContainText("To confirm");
  await expect(waiting.locator("tbody tr").last()).toContainText("No note");
  await expect(hours.getByText("Hours cannot be changed once you have confirmed them.")).toBeVisible();

  await hours.getByRole("button", { name: `Confirm 7 hours for ${firstDay}` }).click();
  await expect(page).toHaveURL(new RegExp(`/employer/placements/${placementId}\\?notice=hours-confirmed&since=\\d+&until=\\d+#hours$`));
  await expect(hours.getByRole("status")).toHaveText(`You confirmed 7 hours for ${firstDay}. The student has been told.`);
  await expect(hours.getByText("7 of 14 hours confirmed")).toBeVisible();
  await expect(hours.getByText("7 hours on 1 day waiting for you to confirm.")).toBeVisible();
  await expect(hours.getByRole("table", { name: "Confirmed hours" }).locator("tbody tr")).toHaveCount(1);
  await expect(status.getByText("7 more hours need to be confirmed before this placement can be marked as complete.")).toBeVisible();
  expect(await hoursRow(first)).toMatchObject({ status: "confirmed", reviewed_by: employer.id });
  expect(await hoursRow(second)).toMatchObject({ status: "submitted", reviewed_by: null });
  expect(await notificationsFor(student.id, "hours_confirmed")).toEqual({ total: 1, unread: 1 });

  await hours.getByRole("button", { name: `Confirm 7 hours for ${secondDay}` }).click();
  await expect(hours.getByRole("status")).toHaveText(`You confirmed 7 hours for ${secondDay}. The student has been told.`);
  await expect(hours.getByText("14 of 14 hours confirmed")).toBeVisible();
  await expect(hours.getByRole("table", { name: "Hours waiting for you to confirm" })).toHaveCount(0);
  await expect(hours.getByRole("table", { name: "Confirmed hours" }).locator("tbody tr")).toHaveCount(2);

  // The target is reached. Marking as complete is final, so it is asked about first.
  await expect(status.getByText("The confirmed hours have reached the target.")).toBeVisible();
  await status.getByRole("link", { name: "Mark as complete" }).click();
  await expect(page.getByRole("heading", { name: "Mark this placement as complete?", level: 1 })).toBeVisible();
  await expect(page.getByText("14 of 14 hours confirmed.")).toBeVisible();
  await expect(page.getByText("This cannot be undone. A complete placement cannot be reopened.")).toBeVisible();
  await expect(page.getByText("There are no hours waiting to be confirmed.")).toBeVisible();
  expect(await placementRow(placementId)).toMatchObject({ status: "in_progress" });
  await page.getByRole("button", { name: "Mark as complete" }).click();
  await expect(page).toHaveURL(`/employer/placements/${placementId}?notice=placement-complete`);
  await expect(page.getByRole("status")).toContainText("The placement is complete. The student and their college have been told.");
  await expect(status.getByText("Complete", { exact: true })).toBeVisible();
  await expect(status.getByText("This placement is complete. It cannot be reopened.")).toBeVisible();
  await expect(status.getByRole("button")).toHaveCount(0);
  await expect(status.getByRole("link")).toHaveCount(0);
  expect(await placementRow(placementId)).toMatchObject({ status: "complete" });
  expect(await notificationsFor(student.id, "placement_complete")).toEqual({ total: 1, unread: 1 });

  // It has moved to "Finished" on the list.
  await page.getByRole("link", { name: "Back to placements" }).click();
  await page.getByRole("link", { name: "Finished (1)" }).click();
  const row = page.getByRole("table", { name: "Placements" }).locator("tbody tr");
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("Alex Student");
  await expect(row).toContainText("Complete");
  await expect(row).toContainText("14 of 14");
});

test("pausing needs a reason; a paused placement can be resumed or ended early", async ({ page }) => {
  const employer = await verifiedEmployer("placement-pause");
  const college = await createCollege("placement-pause");
  const student = await createStudent(college, "Alex Student");
  const { placementId } = await placeStudent({ employer, college, student });
  const waitingHours = await logHours(student, placementId, { hours: 6.5 });
  await signIn(page, employer.email);
  await page.goto(`/employer/placements/${placementId}`);
  const status = statusCard(page);

  // Pause: its own page, and a reason the student and their college will read.
  await status.getByRole("link", { name: "Pause the placement" }).click();
  await expect(page.getByRole("heading", { name: "Pause this placement?", level: 1 })).toBeVisible();
  await expect(page.getByText("Alex Student, Electrical engineering placement")).toBeVisible();
  await expect(page.getByText("The student and their college will be told.")).toBeVisible();
  await expect(page.getByText("The student and their college can read this.")).toBeVisible();
  await page.getByRole("button", { name: "Pause the placement" }).click();
  await expect(alertSaying(page, "There is a problem")).toBeVisible();
  await expect(page.getByText("Say why you are pausing the placement")).toBeVisible();
  expect(await placementRow(placementId)).toMatchObject({ status: "in_progress", status_reason: null });

  await page.getByLabel("Reason for the pause").fill("The workshop is closed for a week.\nBack on Monday.");
  await page.getByRole("button", { name: "Pause the placement" }).click();
  await expect(page).toHaveURL(`/employer/placements/${placementId}?notice=placement-paused`);
  await expect(page.getByRole("status")).toContainText("The placement is paused. The student and their college have been told.");
  await expect(status.getByText("Paused", { exact: true })).toBeVisible();
  await expect(status.getByText("Reason for the pause")).toBeVisible();
  expect(await status.locator("p.whitespace-pre-wrap").textContent()).toBe("The workshop is closed for a week.\nBack on Monday.");
  expect(await placementRow(placementId)).toMatchObject({
    status: "paused",
    status_reason: "The workshop is closed for a week.\nBack on Monday.",
  });
  expect(await notificationsFor(student.id, "placement_paused")).toEqual({ total: 1, unread: 1 });
  expect(await notificationsFor(college.staff.id, "placement_paused")).toEqual({ total: 1, unread: 1 });
  // A paused placement cannot be paused again or marked as complete.
  await expect(status.getByRole("link", { name: "Pause the placement" })).toHaveCount(0);
  await expect(status.getByRole("link", { name: "Mark as complete" })).toHaveCount(0);
  await page.goto(`/employer/placements/${placementId}/pause`);
  await expect(page).toHaveURL(`/employer/placements/${placementId}`);
  await page.goto(`/employer/placements/${placementId}/complete`);
  await expect(page).toHaveURL(`/employer/placements/${placementId}`);

  // Resume: one button. The old reason is no longer shown.
  await status.getByRole("button", { name: "Resume the placement" }).click();
  await expect(page.getByRole("status")).toContainText("The placement is in progress again. The student and their college have been told.");
  await expect(status.getByText("In progress", { exact: true })).toBeVisible();
  await expect(status.getByText("Reason for the pause")).toHaveCount(0);
  await expect(status.getByText("The workshop is closed for a week.")).toHaveCount(0);
  expect(await placementRow(placementId)).toMatchObject({ status: "in_progress" });

  // End early: final, with a reason, on its own page.
  await status.getByRole("link", { name: "End the placement early" }).click();
  await expect(page.getByRole("heading", { name: "End this placement early?", level: 1 })).toBeVisible();
  await expect(page.getByText("This cannot be undone. A placement that has ended early cannot be restarted.")).toBeVisible();
  await expect(page.getByText("6.5 hours on 1 day is waiting for you to confirm. You can still confirm them afterwards.")).toBeVisible();
  await expect(page.getByText("If the placement only needs to stop for a while, go back and pause it instead.")).toBeVisible();
  await page.getByRole("button", { name: "End the placement early" }).click();
  await expect(page.getByText("Say why the placement is ending")).toBeVisible();
  const tooLong = "x".repeat(1001);
  await page.getByLabel("Reason for ending early").fill(tooLong);
  await page.getByRole("button", { name: "End the placement early" }).click();
  await expect(page.getByText("Write a shorter reason, 1,000 characters or fewer")).toBeVisible();
  await expect(page.getByLabel("Reason for ending early")).toHaveValue(tooLong);
  expect(await placementRow(placementId)).toMatchObject({ status: "in_progress" });

  await page.getByLabel("Reason for ending early").fill("We have had to close the site.");
  await page.getByRole("button", { name: "End the placement early" }).click();
  await expect(page).toHaveURL(`/employer/placements/${placementId}?notice=placement-ended`);
  await expect(page.getByRole("status")).toContainText("The placement has ended early. The student and their college have been told.");
  await expect(status.getByText("Ended early", { exact: true })).toBeVisible();
  await expect(status.getByText("Reason it ended")).toBeVisible();
  await expect(status.getByText("We have had to close the site.")).toBeVisible();
  await expect(status.getByRole("button")).toHaveCount(0);
  await expect(status.getByRole("link")).toHaveCount(0);
  expect(await placementRow(placementId)).toMatchObject({ status: "ended_early", status_reason: "We have had to close the site." });
  expect(await notificationsFor(student.id, "placement_ended_early")).toEqual({ total: 1, unread: 1 });

  // The hours logged before it ended can still be confirmed, but no longer queried.
  const hours = hoursCard(page);
  await expect(hours.getByRole("link", { name: /^Query/ })).toHaveCount(0);
  await hours.getByRole("button", { name: /^Confirm 6\.5 hours for/ }).click();
  await expect(hours.getByRole("status")).toContainText("You confirmed 6.5 hours for");
  expect(await hoursRow(waitingHours)).toMatchObject({ status: "confirmed" });

  // None of the pages that change a placement open for one that is over.
  for (const path of ["pause", "end-early", "complete", `hours/${waitingHours}/query`]) {
    await page.goto(`/employer/placements/${placementId}/${path}`);
    await expect(page).toHaveURL(new RegExp(`/employer/placements/${placementId}(#hours)?$`));
  }
});

test("a placement the college paused can only be restarted by the college", async ({ page }) => {
  const employer = await verifiedEmployer("placement-college-pause");
  const college = await createCollege("placement-college-pause");
  const student = await createStudent(college, "Alex Student");
  const { placementId } = await placeStudent({ employer, college, student });
  await setPlacementStatus(college.staff, placementId, "paused", "Alex is unwell. We will be in touch.");
  await signIn(page, employer.email);
  await page.goto(`/employer/placements/${placementId}`);
  const status = statusCard(page);

  await expect(status.getByText("Paused", { exact: true })).toBeVisible();
  await expect(status).toContainText("The student's college paused this placement, so only the college can restart it.");
  await expect(status.getByRole("button", { name: "Resume the placement" })).toHaveCount(0);
  // The college's reason is for the student and the college, not for the employer.
  await expect(status).not.toContainText("Alex is unwell");
  // Ending it early is still the employer's to do.
  await expect(status.getByRole("link", { name: "End the placement early" })).toBeVisible();
  // The database refuses a restart from the employer whatever the page shows.
  await expect(setPlacementStatus(employer, placementId, "in_progress")).rejects.toThrow(
    "The college paused this placement, so only the college can restart it.",
  );

  // Once the college restarts it, the employer can pause it again.
  await setPlacementStatus(college.staff, placementId, "in_progress");
  await page.reload();
  await expect(status.getByText("In progress", { exact: true })).toBeVisible();
  await expect(status.getByRole("link", { name: "Pause the placement" })).toBeVisible();
  await expect(status).not.toContainText("only the college can restart it");
});

test("an approved placement that will never start can be ended before it begins", async ({ page }) => {
  const employer = await verifiedEmployer("placement-not-starting");
  const college = await createCollege("placement-not-starting");
  const student = await createStudent(college, "Alex Student");
  const { placementId } = await placeStudent({ employer, college, student, start: false });
  await signIn(page, employer.email);
  await page.goto(`/employer/placements/${placementId}`);
  const status = statusCard(page);
  await expect(status.getByRole("link", { name: "Pause the placement" })).toHaveCount(0);

  await status.getByRole("link", { name: "It will not go ahead" }).click();
  await expect(page.getByRole("heading", { name: "Say this placement will not go ahead?", level: 1 })).toBeVisible();
  await expect(page.getByText("This cannot be undone. The placement will be marked as ended early and cannot be started.")).toBeVisible();
  await page.getByRole("button", { name: "Confirm it will not go ahead" }).click();
  await expect(page.getByText("Say why the placement is ending")).toBeVisible();
  await page.getByLabel("Reason it will not go ahead").fill("The role is no longer available.");
  await page.getByRole("button", { name: "Confirm it will not go ahead" }).click();
  await expect(page).toHaveURL(`/employer/placements/${placementId}?notice=placement-not-going-ahead`);
  await expect(page.getByRole("status")).toContainText("The placement will not go ahead. The student and their college have been told.");
  await expect(status.getByText("Ended early", { exact: true })).toBeVisible();
  await expect(status.getByText("The role is no longer available.")).toBeVisible();
  expect(await placementRow(placementId)).toMatchObject({ status: "ended_early", status_reason: "The role is no longer available." });
});

test("the database has the last word on marking a placement as complete", async ({ page }) => {
  const employer = await verifiedEmployer("placement-complete-short");
  const college = await createCollege("placement-complete-short");
  const listingId = await publishListing(employer, { places: 2, hours_total: 7 });
  const alex = await createStudent(college, "Alex Student");
  const billie = await createStudent(college, "Billie Student");
  const done = await placeStudent({ employer, college, student: alex, listingId });
  const short = await placeStudent({ employer, college, student: billie, listingId });
  // One placement has every hour confirmed. The other has only some of them.
  await reviewHours(employer, await logHours(alex, done.placementId, { hours: 7 }));
  await reviewHours(employer, await logHours(billie, short.placementId, { hours: 3.5 }));
  await signIn(page, employer.email);

  // Short of the target: the page says how far, and the page that asks does not open.
  await page.goto(`/employer/placements/${short.placementId}`);
  await expect(
    statusCard(page).getByText("3.5 more hours need to be confirmed before this placement can be marked as complete."),
  ).toBeVisible();
  await expect(statusCard(page).getByRole("link", { name: "Mark as complete" })).toHaveCount(0);
  await page.goto(`/employer/placements/${short.placementId}/complete`);
  await expect(page).toHaveURL(`/employer/placements/${short.placementId}`);

  // Asked anyway (the form for the other placement, pointed at this one), the database
  // refuses, and its answer is shown in the site's own words.
  await page.goto(`/employer/placements/${done.placementId}/complete`);
  await expect(page.getByRole("heading", { name: "Mark this placement as complete?", level: 1 })).toBeVisible();
  await setHiddenField(page, "placement_id", short.placementId);
  await page.getByRole("button", { name: "Mark as complete" }).click();
  await expect(
    alertSaying(page, "Only 3.5 of 7 hours are confirmed, so this placement cannot be marked as complete yet."),
  ).toBeVisible();
  expect(await placementRow(short.placementId)).toMatchObject({ status: "in_progress" });
  expect(await placementRow(done.placementId)).toMatchObject({ status: "in_progress" });
});

test("a placement the college did not approve, and one the student cancelled", async ({ page }) => {
  const employer = await verifiedEmployer("placement-not-going-ahead");
  const college = await createCollege("placement-not-going-ahead");
  const listingId = await publishListing(employer, { places: 2 });
  const turnedDown = await createStudent(college, "Alex Student");
  const turnedDownApplication = await applyTo(turnedDown, listingId);
  await setApplicationStatus(employer, turnedDownApplication, "offered");
  const rejectedId = await acceptOffer(turnedDown, turnedDownApplication);
  await decidePlacement(college, rejectedId, false, "Alex needs to finish a resit first.");
  const canceller = await createStudent(college, "Billie Student");
  const cancellerApplication = await applyTo(canceller, listingId);
  await setApplicationStatus(employer, cancellerApplication, "offered");
  const cancelledId = await acceptOffer(canceller, cancellerApplication);
  await setPlacementStatus(canceller, cancelledId, "cancelled", "I have changed my mind.");
  await signIn(page, employer.email);

  await page.goto("/employer/placements?status=not-going-ahead");
  await expect(page.getByRole("link", { name: "Not going ahead (2)" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("table", { name: "Placements" }).locator("tbody tr")).toHaveCount(2);

  // The college's reason was written for the student. The employer is not shown it.
  await page.goto(`/employer/placements/${rejectedId}`);
  const status = statusCard(page);
  await expect(status.getByText("Not approved by the college", { exact: true })).toBeVisible();
  await expect(status.getByText("The student's college did not approve this placement, so it is not going ahead.")).toBeVisible();
  await expect(page.getByText("Alex needs to finish a resit first.")).toHaveCount(0);
  await expect(page.getByText(/Approved by the college/)).toHaveCount(0);
  await expect(status.getByRole("button")).toHaveCount(0);
  await expect(status.getByRole("link")).toHaveCount(0);
  // It never started, so there are no hours to show. Messages and concerns are still there.
  await expect(page.getByRole("heading", { name: "Hours", exact: true })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Messages with Alex Student" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Report a concern" })).toHaveCount(2);

  await page.goto(`/employer/placements/${cancelledId}`);
  await expect(status.getByText("Cancelled", { exact: true })).toBeVisible();
  await expect(status.getByText("The student cancelled this placement before their college had decided on it.")).toBeVisible();
  await expect(page.getByText("I have changed my mind.")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Hours", exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Report a concern" })).toHaveCount(2);
  for (const path of ["pause", "end-early", "complete"]) {
    await page.goto(`/employer/placements/${cancelledId}/${path}`);
    await expect(page).toHaveURL(`/employer/placements/${cancelledId}`);
  }
});

test("a placement the student arranged themselves has no listing or application behind it", async ({ page }) => {
  const employer = await verifiedEmployer("placement-self-found");
  const college = await createCollege("placement-self-found");
  const student = await createStudent(college, "Alex Student");
  const placementId = await logSelfFoundPlacement(student, employer, { roleTitle: "Workshop assistant", hoursTarget: 100 });
  await signIn(page, employer.email);

  await page.goto("/employer/placements?status=waiting");
  const row = page.getByRole("table", { name: "Placements" }).locator("tbody tr");
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("Workshop assistant");
  await expect(row).toContainText("0 of 100");
  await row.getByRole("link", { name: "Alex Student" }).click();

  await expect(page.getByText("Placement: Workshop assistant")).toBeVisible();
  const about = aboutCard(page);
  await expect(about.getByText("Arranged by the student, not through a listing")).toBeVisible();
  await expect(about.getByRole("link")).toHaveCount(0);
  await expect(about.getByText("100 hours", { exact: true })).toBeVisible();
  await expect(
    statusCard(page).getByText(
      "The student added this placement themselves. Their college has to approve it before it can start. If you have not agreed this placement with the student, report a concern.",
    ),
  ).toBeVisible();

  // Once the college approves, it runs like any other placement.
  await decidePlacement(college, placementId);
  await approvedDaysAgo(placementId, 30);
  await page.reload();
  await statusCard(page).getByRole("button", { name: "Confirm the placement has started" }).click();
  await expect(page.getByRole("status")).toContainText("The placement has started.");
  const entry = await logHours(student, placementId, { hours: 4 });
  await page.reload();
  await hoursCard(page).getByRole("button", { name: /^Confirm 4 hours for/ }).click();
  await expect(hoursCard(page).getByText("4 of 100 hours confirmed")).toBeVisible();
  expect(await hoursRow(entry)).toMatchObject({ status: "confirmed" });
});

test("the thread on a placement page works as it does on an application", async ({ page }) => {
  const employer = await verifiedEmployer("placement-thread");
  const college = await createCollege("placement-thread");
  const student = await createStudent(college, "Alex Student");
  const { placementId, applicationId } = await placeStudent({ employer, college, student });
  const threadId = await threadFor({ placementId });
  // A placement has its own thread: what was said about the application stays there.
  await sendMessage(student, await threadFor({ applicationId }), "This was about my application.");
  await sendMessage(student, threadId, "Which entrance should I use on Monday?");
  await sendMessage(college.staff, threadId, "Alex is in college on Fridays.");
  await signIn(page, employer.email);

  await page.goto(`/employer/placements/${placementId}`);
  const card = cardCalled(page, /^Messages with/);
  await expect(card.getByRole("listitem")).toHaveText([
    /^Alex Student, student on .*Which entrance should I use on Monday\?$/,
    /^Chris College, college staff on .*Alex is in college on Fridays\.$/,
  ]);
  await expect(card.getByText("The student's college can read these messages.")).toBeVisible();
  await expect(card.getByText("Do not ask for a phone number, a personal email address or social media.")).toBeVisible();
  expect(await notificationsFor(employer.id, "message_received")).toMatchObject({ unread: 2 });

  await card.getByLabel("Your message").fill("The side gate, by the bike shed.");
  await card.getByRole("button", { name: "Send message" }).click();
  await expect(page).toHaveURL(`/employer/placements/${placementId}?notice=message-sent#new-message`);
  await expect(card.getByRole("status")).toContainText("Your message has been sent.");
  await expect(card.getByRole("listitem")).toHaveCount(3);
  await expect(card.getByRole("listitem").last()).toContainText("Sam Tester (you) on");
  expect((await messagesOn(threadId)).at(-1)).toEqual({ sender_id: employer.id, body: "The side gate, by the bike shed." });
  // Their notification for this thread is read; the one for the application's thread is not.
  expect(await notificationsFor(employer.id, "message_received")).toMatchObject({ unread: 1 });
  // On a placement the college's staff are told about every message.
  expect(await notificationsFor(college.staff.id, "message_received")).toMatchObject({ unread: 1 });

  // A placement that ended early: its thread can still be read, and nobody can add to it.
  // Nor to the application's thread.
  await setPlacementStatus(employer, placementId, "ended_early", "The site has closed.");
  await page.goto(`/employer/placements/${placementId}`);
  await expect(card.getByRole("listitem")).toHaveCount(3);
  await expect(card).toContainText("This conversation is closed");
  await expect(card).toContainText("This placement ended early, so no more messages can be sent.");
  await expect(card).toContainText("The student's college can still read it.");
  await expect(card.getByLabel("Your message")).toHaveCount(0);
  await page.goto(`/employer/applications/${applicationId}`);
  await expect(cardCalled(page, /^Messages with/)).toContainText("This placement ended early, so no more messages can be sent.");
  await expect(cardCalled(page, /^Messages with/).getByLabel("Your message")).toHaveCount(0);
  await expect(sendMessage(student, threadId, "Can I still ask something?")).rejects.toThrow("This conversation is closed.");
});
