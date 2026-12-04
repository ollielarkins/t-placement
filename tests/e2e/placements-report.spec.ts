import { expect, test, type Locator, type Page } from "@playwright/test";
import { signIn } from "./support/people";
import { signedInAs } from "./support/trust";
import {
  alertSaying,
  cardCalled,
  moveToCollege,
  notificationsFor,
  reportsAbout,
  setHiddenField,
  sharedAdmin,
  toldOfReport,
  verifiedEmployer,
} from "./support/pipeline";
import {
  acceptOffer,
  addColleague,
  applyTo,
  createCollege,
  createStudent,
  decidePlacement,
  placeStudent,
  publishListing,
  reportConcern,
  setApplicationStatus,
  setCollegeStatus,
} from "./support/world";

// "Report a concern" about a placement: the page a worried person lands on, what it tells
// them, what it sends and who can see it afterwards.

const CALL_999 = "If someone is in immediate danger, call 999.";

const top = async (locator: Locator) => (await locator.boundingBox())?.y ?? Number.NaN;

async function fillReport(page: Page, kind: string, words: string) {
  await page.getByLabel(kind).check();
  await page.getByLabel("What happened?").fill(words);
}

test("a concern is sent to T-Placement and the student's college, and confirmed", async ({ page }) => {
  const employer = await verifiedEmployer("report-story");
  const colleague = await addColleague(employer, "report-colleague");
  const college = await createCollege("report-story", { name: "Bedford Test College" });
  const student = await createStudent(college, "Alex Student");
  const { placementId } = await placeStudent({ employer, college, student });
  const admin = await sharedAdmin();
  await signIn(page, employer.email);

  // It is offered at the top of the placement page and again in a card of its own.
  await page.goto(`/employer/placements/${placementId}`);
  const card = cardCalled(page, "Worried about something?");
  await expect(card.getByText(CALL_999)).toBeVisible();
  await expect(card.getByRole("link", { name: "Report a concern" })).toHaveAttribute(
    "href",
    `/employer/placements/${placementId}/report`,
  );
  await page.getByRole("link", { name: "Report a concern" }).first().click();
  await expect(page).toHaveURL(`/employer/placements/${placementId}/report`);
  await expect(page.getByRole("heading", { name: "Report a concern", level: 1 })).toBeVisible();
  await expect(page.getByText("About Alex Student's placement: Electrical engineering placement")).toBeVisible();

  // Near the top, before anything has to be filled in: what to do in an emergency.
  const emergency = page.getByText(CALL_999);
  await expect(emergency).toBeVisible();
  expect(await top(emergency)).toBeLessThan(await top(page.getByRole("radio").first()));
  expect(await top(emergency)).toBeLessThan(500);

  // Who will be told, and who will not see it.
  const told = cardCalled(page, "Who will be told");
  await expect(told.getByText("Your report goes to T-Placement and to the student's college, Bedford Test College.")).toBeVisible();
  await expect(told.getByText("Nobody else in your organisation can see your report, and nor can the student.")).toBeVisible();

  // No kind of concern is chosen for the person.
  await expect(page.getByRole("radio")).toHaveCount(4);
  await expect(page.getByRole("radio", { checked: true })).toHaveCount(0);
  await expect(page.getByLabel("Safeguarding: someone may be at risk of harm")).toBeVisible();
  await expect(page.getByLabel("Behaviour or conduct")).toBeVisible();
  await expect(page.getByLabel("Health and safety")).toBeVisible();
  await expect(page.getByLabel("Something else")).toBeVisible();
  await expect(page.getByText("A problem with a listing")).toHaveCount(0);

  // Nothing filled in: both problems are named and nothing is sent.
  await page.getByRole("button", { name: "Send report" }).click();
  await expect(alertSaying(page, "There is a problem")).toBeVisible();
  await expect(page.getByText("Choose what kind of concern it is")).toBeVisible();
  await expect(page.getByText("Say what happened")).toBeVisible();

  // Too long: said plainly, and every word typed is still there.
  const tooLong = "x".repeat(5001);
  await fillReport(page, "Health and safety", tooLong);
  await page.getByRole("button", { name: "Send report" }).click();
  await expect(page.getByText("Write a shorter report, 5,000 characters or fewer")).toBeVisible();
  await expect(page.getByLabel("What happened?")).toHaveValue(tooLong);
  await expect(page.getByLabel("Health and safety")).toBeChecked();
  await expect(page.getByText("Choose what kind of concern it is")).toHaveCount(0);
  await expect(page.getByText("Say what happened")).toHaveCount(0);
  expect(await reportsAbout(placementId)).toEqual([]);

  // Characters that show as nothing do not say what happened either.
  await fillReport(page, "Health and safety", "\u2800\u200b\u2800");
  await page.getByRole("button", { name: "Send report" }).click();
  await expect(page.getByText("Say what happened")).toBeVisible();
  expect(await reportsAbout(placementId)).toEqual([]);

  // Sent: the words arrive exactly as written, and nothing in them is run as HTML.
  const words =
    "On Tuesday a visitor shouted at Alex in the yard.\nI saw it from the office. <b>Alex</b> was upset & left early <script>window.injected = true</script>.";
  await fillReport(page, "Safeguarding: someone may be at risk of harm", words);
  await page.getByRole("button", { name: "Send report" }).click();
  await expect(page).toHaveURL(new RegExp(`/employer/placements/${placementId}/report\\?sent=[0-9a-f-]{36}$`));
  await expect(page.getByRole("heading", { name: "Your report has been sent", level: 1 })).toBeVisible();
  await expect(page.getByRole("status")).toContainText("Your report has been sent to T-Placement.");
  await expect(page.getByRole("status")).toContainText("The student's college, Bedford Test College, can read it too.");
  const sent = cardCalled(page, "What you sent");
  await expect(sent.getByText("Safeguarding: someone may be at risk of harm")).toBeVisible();
  await expect(sent.getByText(/^\d{1,2} [A-Z][a-z]+ \d{4} at \d{2}:\d{2}$/)).toBeVisible();
  expect(await sent.locator("span.whitespace-pre-wrap").textContent()).toBe(words);
  await expect(sent.locator("b, script")).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { injected?: boolean }).injected)).toBeUndefined();
  await expect(page.getByText(CALL_999)).toBeVisible();

  const reports = await reportsAbout(placementId);
  expect(reports).toHaveLength(1);
  expect(reports[0]).toMatchObject({
    raised_by: employer.id,
    placement_id: placementId,
    listing_id: null,
    about_user_id: null,
    category: "safeguarding",
    body: words,
    status: "open",
  });
  expect(page.url()).toContain(`sent=${String(reports[0]?.id)}`);

  // T-Placement's admins and the college's staff are told of this report, and nobody else:
  // not the student, not the person who sent it and not their colleagues.
  const notified = await toldOfReport(String(reports[0]?.id));
  expect(notified.map((person) => person.userId)).toContain(admin.id);
  expect(notified.filter((person) => person.role !== "admin")).toEqual([{ userId: college.staff.id, role: "college" }]);
  expect(await notificationsFor(college.staff.id, "report_raised")).toEqual({ total: 1, unread: 1 });
  expect(await notificationsFor(student.id, "report_raised")).toEqual({ total: 0, unread: 0 });
  expect(await notificationsFor(employer.id, "report_raised")).toEqual({ total: 0, unread: 0 });
  expect(await notificationsFor(colleague.id, "report_raised")).toEqual({ total: 0, unread: 0 });

  await page.getByRole("link", { name: "Back to the placement" }).click();
  await expect(page).toHaveURL(`/employer/placements/${placementId}`);
});

test("a concern raised while the student's college is suspended reaches its staff once the college is verified again", async ({
  page,
  browser,
}) => {
  const employer = await verifiedEmployer("report-college-away");
  const college = await createCollege("report-college-away");
  const { placementId } = await placeStudent({ employer, college, student: await createStudent(college) });
  const admin = await sharedAdmin();
  await setCollegeStatus(admin, college.id, "suspended", "Its safeguarding lead has left.");

  await signIn(page, employer.email);
  await page.goto(`/employer/placements/${placementId}/report`);
  await fillReport(page, "Health and safety", "The guard on the press was missing all week.");
  await page.getByRole("button", { name: "Send report" }).click();
  await expect(page.getByRole("heading", { name: "Your report has been sent", level: 1 })).toBeVisible();
  // A suspended college reads no concerns, so it is not told of this one. T-Placement is.
  const [report] = await reportsAbout(placementId);
  expect((await toldOfReport(String(report?.id))).map((person) => person.userId)).toContain(admin.id);
  expect(await notificationsFor(college.staff.id, "report_raised")).toEqual({ total: 0, unread: 0 });

  // Verified again, its staff are told of it, once.
  await setCollegeStatus(admin, college.id, "verified");
  expect(await notificationsFor(college.staff.id, "report_raised")).toEqual({ total: 1, unread: 1 });
  const staffPage = await signedInAs(browser, college.staff);
  await staffPage.goto("/notifications");
  await expect(staffPage.getByRole("main")).toContainText("Someone has raised a concern about health and safety.");
  await expect(staffPage.getByRole("main")).not.toContainText("guard on the press");
  await staffPage.context().close();
});

test("the same report sent twice is received once", async ({ page }) => {
  const employer = await verifiedEmployer("report-twice");
  const college = await createCollege("report-twice");
  const { placementId } = await placeStudent({ employer, college, student: await createStudent(college) });
  await signIn(page, employer.email);
  const words = "The guard on the lathe was missing on Monday morning.";

  await page.goto(`/employer/placements/${placementId}/report`);
  await fillReport(page, "Health and safety", words);
  await page.getByRole("button", { name: "Send report" }).click();
  await expect(page.getByRole("heading", { name: "Your report has been sent", level: 1 })).toBeVisible();
  const confirmation = page.url();
  expect(await reportsAbout(placementId)).toHaveLength(1);

  // The same words about the same placement again: the first one is confirmed, and no
  // second report goes to T-Placement.
  await page.getByRole("link", { name: "Report something else" }).click();
  await expect(page.getByRole("heading", { name: "Report a concern", level: 1 })).toBeVisible();
  await expect(page.getByLabel("What happened?")).toHaveValue("");
  await fillReport(page, "Health and safety", `  ${words}  `);
  await page.getByRole("button", { name: "Send report" }).click();
  await expect(page.getByRole("heading", { name: "Your report has been sent", level: 1 })).toBeVisible();
  expect(page.url()).toBe(confirmation);
  expect(await reportsAbout(placementId)).toHaveLength(1);

  // Something new is a new report.
  await page.getByRole("link", { name: "Report something else" }).click();
  await fillReport(page, "Health and safety", "It was still missing on Tuesday.");
  await page.getByRole("button", { name: "Send report" }).click();
  await expect(page.getByRole("heading", { name: "Your report has been sent", level: 1 })).toBeVisible();
  expect(page.url()).not.toBe(confirmation);
  expect((await reportsAbout(placementId)).map((report) => report.body)).toEqual([words, "It was still missing on Tuesday."]);

  // The confirmation can be opened again later, and still comes from the database.
  await page.goto(confirmation);
  await expect(cardCalled(page, "What you sent").getByText(words)).toBeVisible();
});

test("the longest report there can be, in letters that take more than one byte, is sent and confirmed", async ({ page }) => {
  const employer = await verifiedEmployer("report-long");
  const college = await createCollege("report-long");
  const { placementId } = await placeStudent({ employer, college, student: await createStudent(college) });
  await signIn(page, employer.email);
  // 5,000 characters, the most a report can hold. Written into a web address, they would not fit.
  const words = `${"Gwelais i'r gard ar goll: ŵ ŷ â ê î ô û. ".repeat(130).slice(0, 4999)}.`;
  expect(words).toHaveLength(5000);

  await page.goto(`/employer/placements/${placementId}/report`);
  await fillReport(page, "Health and safety", words);
  await page.getByRole("button", { name: "Send report" }).click();
  await expect(page.getByRole("heading", { name: "Your report has been sent", level: 1 })).toBeVisible();
  const reports = await reportsAbout(placementId);
  expect(reports.map((report) => report.body)).toEqual([words]);
  expect(page.url()).toContain(`sent=${String(reports[0]?.id)}`);
  expect(await cardCalled(page, "What you sent").locator("span.whitespace-pre-wrap").textContent()).toBe(words);
});

test("when the college has not confirmed the student, the page says the college is not told", async ({ page }) => {
  const employer = await verifiedEmployer("report-unconfirmed");
  const college = await createCollege("report-unconfirmed", { name: "Refusing Test College" });
  const student = await createStudent(college, "Casey Unconfirmed");
  const applicationId = await applyTo(student, await publishListing(employer));
  await setApplicationStatus(employer, applicationId, "offered");
  const placementId = await acceptOffer(student, applicationId);
  // The college refuses the placement, and the student moves to another college, which has
  // not confirmed them yet. (A placement under way always has a confirmed student.)
  await decidePlacement(college, placementId, false, "We are not sure this employer suits this student.");
  const newCollege = await createCollege("report-moved", { name: "Unconfirming Test College" });
  await moveToCollege(student, newCollege, "Casey Unconfirmed");
  await signIn(page, employer.email);

  await page.goto(`/employer/placements/${placementId}/report`);
  await expect(page.getByText(CALL_999)).toBeVisible();
  await expect(
    page.getByText("Your report goes to T-Placement. The student's college will not be told, because it has not confirmed this student yet."),
  ).toBeVisible();
  await expect(page.getByText("Unconfirming Test College")).toHaveCount(0);

  await fillReport(page, "Something else", "Casey has not been told where to go on the first day.");
  await page.getByRole("button", { name: "Send report" }).click();
  await expect(page.getByRole("status")).toContainText("Your report has been sent to T-Placement.");
  await expect(page.getByRole("status")).toContainText(
    "The student's college cannot read it, because it has not confirmed this student yet.",
  );
  const reports = await reportsAbout(placementId);
  expect(reports).toHaveLength(1);
  // Only T-Placement's admins are told of it.
  const notified = await toldOfReport(String(reports[0]?.id));
  expect(notified.length).toBeGreaterThan(0);
  expect(notified.filter((person) => person.role !== "admin")).toEqual([]);
  expect(await notificationsFor(college.staff.id, "report_raised")).toEqual({ total: 0, unread: 0 });
  expect(await notificationsFor(newCollege.staff.id, "report_raised")).toEqual({ total: 0, unread: 0 });
});

test("a concern can be raised whatever became of the placement, by any member", async ({ page }) => {
  const employer = await verifiedEmployer("report-any-status");
  const colleague = await addColleague(employer, "report-member");
  const college = await createCollege("report-any-status");
  const student = await createStudent(college, "Alex Student");
  const applicationId = await applyTo(student, await publishListing(employer));
  await setApplicationStatus(employer, applicationId, "offered");
  const placementId = await acceptOffer(student, applicationId);
  await decidePlacement(college, placementId, false, "Not suitable this term.");
  // A plain member of the organisation, about a placement the college turned down.
  await signIn(page, colleague.email);

  await page.goto(`/employer/placements/${placementId}`);
  await cardCalled(page, "Worried about something?").getByRole("link", { name: "Report a concern" }).click();
  await fillReport(page, "Behaviour or conduct", "Alex was told not to come back by someone who is not their supervisor.");
  await page.getByRole("button", { name: "Send report" }).click();
  await expect(page.getByRole("heading", { name: "Your report has been sent", level: 1 })).toBeVisible();
  const reports = await reportsAbout(placementId);
  expect(reports).toHaveLength(1);
  expect(reports[0]).toMatchObject({ raised_by: colleague.id, category: "conduct" });
  const confirmation = page.url();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in/);

  // Nobody else in the organisation can read it back: not even its admin, with the address.
  await signIn(page, employer.email);
  await page.goto(confirmation);
  await expect(page.getByRole("heading", { name: "Report a concern", level: 1 })).toBeVisible();
  await expect(page.getByText("Alex was told not to come back")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Your report has been sent" })).toHaveCount(0);
});

test("a concern cannot be raised about another employer's placement, or signed out", async ({ page, context }) => {
  const owner = await verifiedEmployer("report-owner");
  const other = await verifiedEmployer("report-other");
  const college = await createCollege("report-owner");
  const ownerPlacement = await placeStudent({ employer: owner, college, student: await createStudent(college, "Alex Student") });
  const ownPlacement = await placeStudent({ employer: other, college, student: await createStudent(college, "Billie Student") });
  await signIn(page, other.email);

  // The form carries the placement's id in a hidden field. Pointed at someone else's:
  await page.goto(`/employer/placements/${ownPlacement.placementId}/report`);
  await setHiddenField(page, "placement_id", ownerPlacement.placementId);
  await fillReport(page, "Something else", "Written about a placement that is not mine.");
  await page.getByRole("button", { name: "Send report" }).click();
  await expect(alertSaying(page, "We could not find that placement.")).toBeVisible();
  await expect(page.getByLabel("What happened?")).toHaveValue("Written about a placement that is not mine.");

  // And at something that is not a placement at all.
  await page.goto(`/employer/placements/${ownPlacement.placementId}/report`);
  await setHiddenField(page, "placement_id", "not-a-placement");
  await fillReport(page, "Something else", "Written about nothing.");
  await page.getByRole("button", { name: "Send report" }).click();
  await expect(alertSaying(page, "We could not find that placement.")).toBeVisible();

  // Someone else's confirmation address shows nothing of theirs.
  await reportConcern(owner, { placementId: ownerPlacement.placementId, body: "The owner's own report." });
  const ownerReport = (await reportsAbout(ownerPlacement.placementId))[0];
  await page.goto(`/employer/placements/${ownPlacement.placementId}/report?sent=${String(ownerReport?.id)}`);
  await expect(page.getByRole("heading", { name: "Report a concern", level: 1 })).toBeVisible();
  await expect(page.getByText("The owner's own report.")).toHaveCount(0);

  // Signed out while the form is open.
  await page.goto(`/employer/placements/${ownPlacement.placementId}/report`);
  await fillReport(page, "Something else", "Written after signing out.");
  await context.clearCookies();
  await page.getByRole("button", { name: "Send report" }).click();
  await expect(page).toHaveURL(/\/sign-in/);

  expect((await reportsAbout(ownerPlacement.placementId)).map((report) => report.body)).toEqual(["The owner's own report."]);
  expect(await reportsAbout(ownPlacement.placementId)).toEqual([]);
});

test("a flood of reports is held back, with what to do in an emergency", async ({ page }) => {
  const employer = await verifiedEmployer("report-flood");
  const college = await createCollege("report-flood");
  const { placementId } = await placeStudent({ employer, college, student: await createStudent(college) });
  for (let number = 1; number <= 20; number += 1) {
    await reportConcern(employer, { placementId, category: "other", body: `Report number ${number}.` });
  }
  await signIn(page, employer.email);

  await page.goto(`/employer/placements/${placementId}/report`);
  await fillReport(page, "Something else", "One more straight away.");
  await page.getByRole("button", { name: "Send report" }).click();
  await expect(
    alertSaying(
      page,
      "You have sent a lot of reports in the last few minutes. Wait a few minutes, then send this one. If someone is in immediate danger, call 999.",
    ),
  ).toBeVisible();
  await expect(page.getByLabel("What happened?")).toHaveValue("One more straight away.");
  await expect(page.getByLabel("Something else")).toBeChecked();
  expect(await reportsAbout(placementId)).toHaveLength(20);
});
