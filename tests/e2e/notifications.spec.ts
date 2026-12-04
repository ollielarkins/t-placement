import { randomUUID } from "node:crypto";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { createAccount, createEmployer, PASSWORD, signIn } from "./support/people";
import {
  addNotifications,
  alertSaying,
  checkDocument,
  confirmHours,
  inboxOf,
  momentInWords,
  removeColleague,
  resubmitOrganisation,
  signedInAs,
  statusSaying,
  uniqueName,
  unreadCountOf,
} from "./support/trust";
import {
  addColleague,
  addDocument,
  applyTo,
  createCollege,
  createPlatformAdmin,
  createStudent,
  createVerifiedEmployer,
  logHours,
  placeStudent,
  publishListing,
  reportConcern,
  sendMessage,
  setListingStatus,
  setOrganisationStatus,
  threadFor,
} from "./support/world";

// The notifications page: what each person has been told, in plain words, with a way to
// the thing it is about. These stories follow an employer, T-Placement's own staff, a
// student and a college's staff, and check that nobody can touch anybody else's.

const NOTIFICATIONS = "/notifications";

const heading = (page: Page) => page.getByRole("heading", { name: "Notifications", level: 1 });
const list = (page: Page) => page.getByRole("list", { name: "Your notifications, newest first" });
const rows = (page: Page) => list(page).getByRole("listitem");
// The sentence of each notification, top to bottom.
const sentences = (page: Page) => rows(page).locator("p[id]");
const rowSaying = (page: Page, text: string) => rows(page).filter({ hasText: text });
const unreadMarks = (page: Page) => rows(page).getByText("Unread", { exact: true });
// The link in the header of every page, with the number of unread notifications.
const inHeader = (page: Page) => page.getByRole("banner").getByRole("link", { name: /^Notifications/ });
const markAll = (page: Page) => page.getByRole("button", { name: "Mark all as read" });

// Changes a hidden field inside one form, the way someone could with the browser's own
// tools, to send an id the page did not offer.
async function setHidden(scope: Locator, name: string, value: string) {
  await scope.locator(`input[type="hidden"][name="${name}"]`).evaluate((input, next) => {
    (input as HTMLInputElement).value = next;
  }, value);
}

test("an employer is told what has happened, newest first, and opening a notification marks it read", async ({ page }) => {
  const admin = await createPlatformAdmin("notify-admin");
  const employer = await createVerifiedEmployer("notify-employer", "Notified Works Ltd", admin);
  const college = await createCollege("notify-college");
  const student = await createStudent(college, "Alex Student");
  const { applicationId, placementId } = await placeStudent({ employer, college, student, listing: { title: "Junior CAD technician" } });
  await sendMessage(student, await threadFor({ placementId }), "What time should I arrive on Monday?");

  // The number of unread notifications is in the header of every page.
  await signIn(page, employer.email);
  await expect(inHeader(page)).toHaveText("Notifications 8 unread");
  await inHeader(page).click();
  await expect(heading(page)).toBeVisible();
  await expect(page.getByRole("main")).toContainText("You have 8 unread notifications.");

  // One sentence each, newest first. Listings, placements and the organisation are named.
  await expect(sentences(page)).toHaveText([
    "You have a new message about the placement “Junior CAD technician”.",
    "The placement “Junior CAD technician” is now in progress.",
    "The placement “Junior CAD technician” has been approved by the college.",
    "A student has accepted your offer for “Junior CAD technician”.",
    "A student has applied for “Junior CAD technician”.",
    "T-Placement has verified Notified Works Ltd.",
    "T-Placement has checked your risk assessment.",
    "T-Placement has checked your employer's liability insurance.",
  ]);
  // Unread ones say so in words, and each says when it was sent.
  await expect(unreadMarks(page)).toHaveCount(8);
  const stored = await inboxOf(employer);
  expect(stored.map((notification) => notification.kind)).toEqual([
    "message_received",
    "placement_in_progress",
    "placement_approved",
    "offer_accepted",
    "new_application",
    "organisation_verified",
    "document_checked",
    "document_checked",
  ]);
  await expect(rows(page).first()).toContainText(momentInWords(stored[0]?.created_at ?? ""));
  await expect(rows(page).last()).toContainText(momentInWords(stored[7]?.created_at ?? ""));
  // No student is named, and what a message says stays in its thread.
  await expect(page.getByRole("main")).not.toContainText("Alex");
  await expect(page.getByRole("main")).not.toContainText("Monday");
  // Looking at the page has marked nothing.
  expect(await unreadCountOf(employer)).toBe(8);

  // Opening one goes to the thing it is about and marks that one as read.
  const applied = rowSaying(page, "A student has applied for “Junior CAD technician”.");
  await expect(applied.getByRole("button", { name: "View application" })).toHaveAccessibleDescription(
    "A student has applied for “Junior CAD technician”.",
  );
  await applied.getByRole("button", { name: "View application" }).click();
  await expect(page).toHaveURL(`/employer/applications/${applicationId}`);
  await expect(inHeader(page)).toHaveText("Notifications 7 unread");
  expect((await inboxOf(employer)).filter((notification) => notification.read_at !== null).map((notification) => notification.kind)).toEqual([
    "new_application",
  ]);

  // Back on the list it is no longer marked unread, and its button is now a plain link.
  await inHeader(page).click();
  await expect(heading(page)).toBeVisible();
  await expect(page.getByRole("main")).toContainText("You have 7 unread notifications.");
  await expect(unreadMarks(page)).toHaveCount(7);
  await expect(applied.getByText("Unread", { exact: true })).toHaveCount(0);
  await expect(applied.getByRole("button")).toHaveCount(0);
  await expect(applied.getByRole("link", { name: "View application" })).toHaveAttribute("href", `/employer/applications/${applicationId}`);

  // Each kind leads to its own page: the organisation's checks, and the placement.
  await rowSaying(page, "T-Placement has verified Notified Works Ltd.").getByRole("button", { name: "View your checks" }).click();
  await expect(page).toHaveURL("/employer/organisation/verification");
  await expect(page.getByRole("heading", { name: "Checks and documents", level: 1 })).toBeVisible();
  await expect(inHeader(page)).toHaveText("Notifications 6 unread");
  await page.goto(NOTIFICATIONS);
  await rowSaying(page, "You have a new message about the placement").getByRole("button", { name: "View placement" }).click();
  await expect(page).toHaveURL(`/employer/placements/${placementId}`);
  await expect(inHeader(page)).toHaveText("Notifications 5 unread");

  // Everything else at once.
  await page.goto(NOTIFICATIONS);
  await expect(page.getByRole("main")).toContainText("You have 5 unread notifications.");
  await markAll(page).click();
  await expect(page).toHaveURL(`${NOTIFICATIONS}?notice=all-read`);
  await expect(statusSaying(page, "Your notifications have been marked as read.")).toBeVisible();
  await expect(page.getByRole("main")).toContainText("You have no unread notifications.");
  await expect(unreadMarks(page)).toHaveCount(0);
  await expect(page.getByRole("main").getByRole("button")).toHaveCount(0);
  await expect(rows(page)).toHaveCount(8);
  await expect(list(page).getByRole("link")).toHaveCount(8);
  await expect(inHeader(page)).toHaveText("Notifications");
  expect(await unreadCountOf(employer)).toBe(0);
});

test("nobody can open or mark somebody else's notifications", async ({ page, browser }) => {
  const admin = await createPlatformAdmin("notify-private-admin");
  const employer = await createEmployer("notify-private", "Private Works Ltd");
  const colleague = await addColleague(employer, "notify-colleague");
  // T-Placement checks a document: everyone in the organisation is told, each in their own list.
  await checkDocument(admin, await addDocument(employer, "insurance"));
  const stranger = await createAccount("notify-stranger");
  await addNotifications(stranger, [{ kind: "something_new" }]);
  const [mine] = await inboxOf(employer);
  const [colleagues] = await inboxOf(colleague);
  const [strangers] = await inboxOf(stranger);
  if (!mine || !colleagues || !strangers) throw new Error("The notifications were not made");

  await signIn(page, employer.email);
  await page.goto(NOTIFICATIONS);
  await expect(heading(page)).toBeVisible();
  await expect(sentences(page)).toHaveText(["T-Placement has checked your employer's liability insurance."]);
  await expect(inHeader(page)).toHaveText("Notifications 1 unread");
  await expect(page.getByRole("main")).toContainText("You have 1 unread notification.");
  expect(await page.content()).not.toContain(colleagues.id);

  // Somebody else's id, sent through the form on their own notification: not found, and
  // nothing is marked. The same for an id that does not exist and for something that is not an id.
  for (const id of [colleagues.id, strangers.id, randomUUID(), "not-an-id", ""]) {
    await setHidden(rows(page).first(), "id", id);
    await rows(page).first().getByRole("button", { name: "View your checks" }).click();
    await expect(alertSaying(page, "That notification could not be found. Go back to your notifications and try again.")).toBeVisible();
    await expect(page).toHaveURL(NOTIFICATIONS);
    await page.reload();
    await expect(heading(page)).toBeVisible();
  }
  expect(await unreadCountOf(employer)).toBe(1);
  expect(await unreadCountOf(colleague)).toBe(1);
  expect(await unreadCountOf(stranger)).toBe(1);

  // "Mark all as read" up to somebody else's notification marks nobody's.
  for (const id of [colleagues.id, strangers.id, "not-an-id"]) {
    await setHidden(page.getByRole("main"), "newest", id);
    await markAll(page).click();
    await expect(alertSaying(page, "Nothing was marked as read. Go back to your notifications and try again.")).toBeVisible();
    await page.reload();
    await expect(heading(page)).toBeVisible();
  }
  expect(await unreadCountOf(employer)).toBe(1);
  expect(await unreadCountOf(colleague)).toBe(1);
  expect(await unreadCountOf(stranger)).toBe(1);

  // Reading their own leaves their colleague's copy unread.
  await markAll(page).click();
  await expect(statusSaying(page, "Your notifications have been marked as read.")).toBeVisible();
  expect(await unreadCountOf(employer)).toBe(0);
  expect(await unreadCountOf(colleague)).toBe(1);

  const colleaguePage = await signedInAs(browser, colleague);
  await expect(inHeader(colleaguePage)).toHaveText("Notifications 1 unread");
  await colleaguePage.goto(NOTIFICATIONS);
  await expect(sentences(colleaguePage)).toHaveText(["T-Placement has checked your employer's liability insurance."]);
  await expect(unreadMarks(colleaguePage)).toHaveCount(1);
  // A plain member reaches the same page from theirs.
  await rows(colleaguePage).first().getByRole("button", { name: "View your checks" }).click();
  await expect(colleaguePage).toHaveURL("/employer/organisation/verification");
  expect(await unreadCountOf(colleague)).toBe(0);
  await colleaguePage.context().close();
  expect(await unreadCountOf(stranger)).toBe(1);
});

test("T-Placement's staff are told about new employers, employers asking again, and concerns", async ({ page }) => {
  // Everything that is not the point of the story first, with a different admin, so the
  // admin in the story has only just been created when their notifications arrive.
  const helper = await createPlatformAdmin("notify-helper");
  const established = await createVerifiedEmployer("notify-established", "Established Works Ltd", helper);
  const listingId = await publishListing(established, { title: "Workshop assistant" });
  const college = await createCollege("notify-tp-college");
  const student = await createStudent(college, "Alex Student");

  const admin = await createPlatformAdmin("notify-tp");
  const name = uniqueName("Fresh Start");
  const employer = await createEmployer("notify-fresh", name);
  await setOrganisationStatus(admin, employer.organisationId, "rejected", "We could not read the insurance certificate.");
  await resubmitOrganisation(employer);
  await reportConcern(student, { listingId, category: "listing", body: "The hours in this listing do not match what I was told." });

  await signIn(page, admin.email);
  await page.goto(NOTIFICATIONS);
  await expect(heading(page)).toBeVisible();

  // Other tests add employers and concerns at the same time, and every admin is told about
  // all of them, so the rows are found by what they say and not by where they are.
  const signedUp = rowSaying(page, `${name} has signed up as an employer.`);
  const askedAgain = rowSaying(page, `${name} has asked to be checked again.`);
  const concern = rowSaying(page, "Someone has raised a concern about a listing.").first();
  await expect(signedUp).toHaveCount(1);
  await expect(askedAgain).toHaveCount(1);
  await expect(concern).toBeVisible();
  await expect(signedUp.getByText("Unread", { exact: true })).toBeVisible();
  // What the concern says, and who raised it, stay on the concerns page.
  await expect(page.getByRole("main")).not.toContainText("The hours in this listing");
  await expect(page.getByRole("main")).not.toContainText("Alex");

  await signedUp.getByRole("button", { name: "View employer" }).click();
  await expect(page).toHaveURL(`/admin/employers/${employer.organisationId}`);
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();

  await page.goto(NOTIFICATIONS);
  await expect(signedUp.getByText("Unread", { exact: true })).toHaveCount(0);
  await expect(signedUp.getByRole("link", { name: "View employer" })).toHaveAttribute("href", `/admin/employers/${employer.organisationId}`);
  await expect(askedAgain.getByText("Unread", { exact: true })).toBeVisible();
  await askedAgain.getByRole("button", { name: "View employer" }).click();
  await expect(page).toHaveURL(`/admin/employers/${employer.organisationId}`);

  await page.goto(NOTIFICATIONS);
  await rowSaying(page, "Someone has raised a concern about a listing.").first().getByRole("button", { name: "View concerns" }).click();
  await expect(page).toHaveURL("/admin/concerns");
  await expect(page.getByRole("heading", { name: "Concerns", level: 1 })).toBeVisible();

  const read = (await inboxOf(admin)).filter((notification) => notification.read_at !== null);
  expect(read.map((notification) => notification.kind).toSorted()).toEqual(["employer_signed_up", "organisation_resubmitted", "report_raised"]);
});

test("a student and their college's staff are told in plain words, with nothing to open yet", async ({ page, browser }) => {
  const admin = await createPlatformAdmin("notify-learner-admin");
  const employer = await createVerifiedEmployer("notify-learner-employer", "Learning Works Ltd", admin);
  const college = await createCollege("notify-learner-college");
  const student = await createStudent(college, "Alex Student");
  const { placementId } = await placeStudent({ employer, college, student, listing: { title: "Junior CAD technician" } });
  await confirmHours(employer, await logHours(student, placementId));
  await sendMessage(employer, await threadFor({ placementId }), "Please bring safety boots on your first day.");
  await reportConcern(employer, { placementId, category: "conduct", body: "A visitor was rude to our student on site." });

  // The student.
  await signIn(page, student.email);
  await expect(inHeader(page)).toHaveText("Notifications 5 unread");
  await page.goto(NOTIFICATIONS);
  await expect(heading(page)).toBeVisible();
  await expect(sentences(page)).toHaveText([
    "You have a new message about the placement “Junior CAD technician”.",
    "Hours you logged for “Junior CAD technician” have been confirmed.",
    "Your placement “Junior CAD technician” is now in progress.",
    "Your placement “Junior CAD technician” has been approved by the college.",
    "You have been offered a placement: “Junior CAD technician”.",
  ]);
  // Students' pages are not built yet, so there is nowhere to go: each can only be marked as read.
  await expect(list(page).getByRole("link")).toHaveCount(0);
  await expect(list(page).getByRole("button", { name: "Mark as read" })).toHaveCount(5);
  await expect(page.getByRole("main")).not.toContainText("safety boots");

  const offered = rowSaying(page, "You have been offered a placement");
  await offered.getByRole("button", { name: "Mark as read" }).click();
  await expect(offered.getByText("Unread", { exact: true })).toHaveCount(0);
  await expect(page).toHaveURL(NOTIFICATIONS);
  await expect(offered.getByRole("button")).toHaveCount(0);
  await expect(unreadMarks(page)).toHaveCount(4);
  await expect(page.getByRole("main")).toContainText("You have 4 unread notifications.");
  await expect(inHeader(page)).toHaveText("Notifications 4 unread");
  expect((await inboxOf(student)).filter((notification) => notification.read_at !== null).map((notification) => notification.kind)).toEqual([
    "application_offered",
  ]);

  // The college's staff. The concern is theirs to know about, but not its words.
  const staffPage = await signedInAs(browser, college.staff);
  await staffPage.goto(NOTIFICATIONS);
  await expect(heading(staffPage)).toBeVisible();
  await expect(sentences(staffPage)).toHaveText([
    "Someone has raised a concern about behaviour or conduct.",
    "You have a new message about the placement “Junior CAD technician”.",
    "The placement “Junior CAD technician” is now in progress.",
    "The placement “Junior CAD technician” is waiting for your college to approve it.",
  ]);
  await expect(list(staffPage).getByRole("link")).toHaveCount(0);
  await expect(list(staffPage).getByRole("button", { name: "Mark as read" })).toHaveCount(4);
  await expect(staffPage.getByRole("main")).not.toContainText("Alex");
  await expect(staffPage.getByRole("main")).not.toContainText("rude");
  await markAll(staffPage).click();
  await expect(statusSaying(staffPage, "Your notifications have been marked as read.")).toBeVisible();
  await expect(staffPage.getByRole("main").getByRole("button")).toHaveCount(0);
  expect(await unreadCountOf(college.staff)).toBe(0);
  await staffPage.context().close();
  // The student's are untouched by any of that.
  expect(await unreadCountOf(student)).toBe(4);
});

test("a notification about something the person can no longer see has no name and no link", async ({ page }) => {
  const admin = await createPlatformAdmin("notify-gone-admin");
  const employer = await createVerifiedEmployer("notify-gone", "Moving On Works Ltd", admin);
  const colleague = await addColleague(employer, "notify-leaver");
  const college = await createCollege("notify-gone-college");
  const student = await createStudent(college);
  const listingId = await publishListing(employer, { title: "Trainee machinist" });
  const applicationId = await applyTo(student, listingId);

  await signIn(page, colleague.email);
  await page.goto(NOTIFICATIONS);
  await expect(sentences(page)).toHaveText(["A student has applied for “Trainee machinist”."]);
  await expect(rows(page).first().getByRole("button", { name: "View application" })).toBeVisible();

  // The listing is taken down and the colleague leaves the organisation while the page is open.
  await setListingStatus(employer, listingId, "paused");
  await removeColleague(employer, employer.organisationId, colleague);

  // The button they can still see marks the notification as read and leads nowhere they cannot go.
  await rows(page).first().getByRole("button", { name: "View application" }).click();
  await expect(page).toHaveURL(NOTIFICATIONS);
  await expect(sentences(page)).toHaveText(["A student has applied for one of your listings."]);
  await expect(list(page).getByRole("link")).toHaveCount(0);
  await expect(list(page).getByRole("button")).toHaveCount(0);
  await expect(page.getByRole("main")).not.toContainText("Trainee machinist");
  expect(await page.content()).not.toContain(applicationId);
  expect(await unreadCountOf(colleague)).toBe(0);
});

test("only the newest 100 are listed, and marking all as read reaches the older ones too", async ({ page }) => {
  const account = await createAccount("notify-many");
  const odd = [
    // Oldest of the six on top: kinds and payloads that are not what the site expects.
    { kind: "report_raised", payload: { report_id: randomUUID(), category: "safeguarding" } },
    { kind: "constructor" },
    { kind: "something_new", payload: { placement_id: randomUUID() } },
    { kind: "new_application", payload: "not an object" },
    { kind: "organisation_verified", payload: { organisation_id: "'; drop table notifications; --" } },
    { kind: "offer_accepted", payload: { placement_id: "../../admin" } },
  ];
  // A person never has two unread notifications that say the same thing, so each of the 99
  // carries something of its own that the site does not read.
  const filler = Array.from({ length: 99 }, (_, index) => ({ kind: "listing_closed", payload: { filler: index } }));
  await addNotifications(account, [...filler, ...odd]);
  expect(await unreadCountOf(account)).toBe(105);

  await signIn(page, account.email);
  await expect(inHeader(page)).toHaveText("Notifications 99+ unread");
  await page.goto(NOTIFICATIONS);
  await expect(heading(page)).toBeVisible();
  await expect(page.getByRole("main")).toContainText("You have 105 unread notifications.");
  await expect(rows(page)).toHaveCount(100);
  await expect(page.getByRole("main")).toContainText("Only your 100 newest notifications are shown.");

  // Each gets a sentence that claims no more than is known, and none of them a link.
  await expect(sentences(page).nth(0)).toHaveText("A student has accepted your offer of a placement.");
  await expect(sentences(page).nth(1)).toHaveText("T-Placement has verified your organisation.");
  await expect(sentences(page).nth(2)).toHaveText("A student has applied for one of your listings.");
  await expect(sentences(page).nth(3)).toHaveText("You have a new notification.");
  await expect(sentences(page).nth(4)).toHaveText("You have a new notification.");
  await expect(sentences(page).nth(5)).toHaveText("Someone has raised a concern about safeguarding.");
  await expect(sentences(page).nth(6)).toHaveText("T-Placement has closed one of your listings.");
  await expect(list(page).getByRole("link")).toHaveCount(0);
  await expect(list(page).getByRole("button", { name: "Mark as read" })).toHaveCount(100);
  expect(await page.content()).not.toContain("drop table");
  expect(await page.content()).not.toContain("../../admin");

  await markAll(page).click();
  await expect(statusSaying(page, "Your notifications have been marked as read.")).toBeVisible();
  await expect(page.getByRole("main")).toContainText("You have no unread notifications.");
  await expect(rows(page)).toHaveCount(100);
  await expect(inHeader(page)).toHaveText("Notifications");
  // The five that were too old to be listed are read as well.
  expect(await unreadCountOf(account)).toBe(0);
});

test("a notification that arrives after the page was opened stays unread when all are marked as read", async ({ page }) => {
  const account = await createAccount("notify-late");
  await addNotifications(account, [{ kind: "listing_paused" }, { kind: "listing_closed" }]);

  await signIn(page, account.email);
  await page.goto(NOTIFICATIONS);
  await expect(sentences(page)).toHaveText(["T-Placement has closed one of your listings.", "T-Placement has paused one of your listings."]);

  const [late] = await addNotifications(account, [{ kind: "document_checked", payload: { kind: "risk_assessment" } }]);
  await markAll(page).click();
  await expect(statusSaying(page, "Your notifications have been marked as read.")).toBeVisible();

  // They have not seen it, so it is still waiting for them.
  await expect(page.getByRole("main")).toContainText("You have 1 unread notification.");
  await expect(sentences(page)).toHaveText([
    "T-Placement has checked your risk assessment.",
    "T-Placement has closed one of your listings.",
    "T-Placement has paused one of your listings.",
  ]);
  await expect(unreadMarks(page)).toHaveCount(1);
  await expect(rows(page).first().getByText("Unread", { exact: true })).toBeVisible();
  await expect(inHeader(page)).toHaveText("Notifications 1 unread");
  expect((await inboxOf(account)).filter((notification) => notification.read_at === null).map((notification) => notification.id)).toEqual([late?.id]);
});

test("someone with no notifications is told so", async ({ page }) => {
  const account = await createAccount("notify-none");
  await signIn(page, account.email);
  await expect(inHeader(page)).toHaveText("Notifications");
  await inHeader(page).click();
  await expect(heading(page)).toBeVisible();
  await expect(page.getByRole("main")).toContainText("You have no notifications");
  await expect(list(page)).toHaveCount(0);
  await expect(page.getByRole("main").getByRole("button")).toHaveCount(0);
  await expect(page.getByRole("main")).not.toContainText("unread");
});

test("a signed-out visitor is sent to sign in, and comes back to their notifications", async ({ page }) => {
  const account = await createAccount("notify-signed-out");
  await addNotifications(account, [{ kind: "listing_paused" }]);

  await page.goto(NOTIFICATIONS);
  await expect(page).toHaveURL(`/sign-in?next=${encodeURIComponent(NOTIFICATIONS)}`);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.locator("body")).not.toContainText("T-Placement has paused");
  await page.getByLabel("Email address").fill(account.email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(NOTIFICATIONS);
  await expect(sentences(page)).toHaveText(["T-Placement has paused one of your listings."]);
});
