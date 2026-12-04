import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { emailLink } from "./support/mail";
import { createAccount, createAccountAt, createEmployer, newEmail, PASSWORD, signIn } from "./support/people";
import { verifiedEmployer } from "./support/pipeline";
import {
  alertSaying,
  cancelInvitation,
  expireInvitation,
  invitationWithToken,
  invite,
  inviteFromColleges,
  momentInWords,
  rolesIn,
  setHiddenField,
  signedInAs,
  standingOf,
  statusSaying,
} from "./support/trust";
import { createCollege, createPlatformAdmin, createStudent } from "./support/world";

// Joining an organisation with an invitation: the page an invitation link leads to, and
// the invitations listed on "get started" for someone who has an account and no
// organisation. These stories follow the person who was invited, and everyone the link
// must not work for.

const linkFor = (token: string) => `/invite?token=${token}`;

// One row of the list that says what is offered, found by its label.
const detail = (page: Page, label: string) =>
  page
    .getByRole("main")
    .locator("dl > div")
    .filter({ has: page.locator("dt", { hasText: new RegExp(`^${label}$`) }) })
    .locator("dd");

const personRow = (page: Page, email: string) =>
  page.getByRole("table", { name: "People in your organisation, in the order they joined" }).getByRole("row").filter({ hasText: email });

const invitations = (page: Page) => page.getByRole("region", { name: /^Your invitations?$/ });
const invitationCard = (page: Page, title: string) =>
  invitations(page).getByRole("listitem").filter({ has: page.getByRole("heading", { name: title, exact: true }) });

// The one thing said about every link that does not work, with nothing to press.
async function expectCannotBeUsed(page: Page) {
  await expect(page.getByRole("heading", { name: "This invitation cannot be used", level: 1 })).toBeVisible();
  await expect(page.getByRole("main")).toContainText(
    "The link may have been used already, cancelled or replaced by a newer one, or it may have run out. Ask the person who invited you to send a new one.",
  );
  await expect(page.getByRole("main").getByRole("button")).toHaveCount(0);
}

test("someone who is signed out opens their invitation, signs in and joins", async ({ page, browser }) => {
  const employer = await verifiedEmployer("invite-admin", "Joinable Works Ltd");
  const email = newEmail("invited");
  const invitation = await invite(employer, employer.organisationId, email);
  const colleague = await createAccountAt(email, "Robin Colleague");
  const link = linkFor(invitation.token);

  // Signed out, the link leads to sign-in and says nothing about who invited whom.
  await page.goto(link);
  await expect(page).toHaveURL(`/sign-in?next=${encodeURIComponent(link)}`);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.locator("body")).not.toContainText("Joinable Works Ltd");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();

  // Signing in comes back to the invitation, which says what is offered.
  await expect(page).toHaveURL(link);
  await expect(page.getByRole("heading", { name: "Join Joinable Works Ltd as a member", level: 1 })).toBeVisible();
  await expect(detail(page, "Organisation")).toHaveText("Joinable Works Ltd");
  await expect(detail(page, "Your role")).toContainText("Member");
  await expect(detail(page, "Your role")).toContainText("Can manage listings, applications, placements and messages.");
  await expect(detail(page, "You are signed in as")).toHaveText(email);
  await expect(detail(page, "Can be used until")).toHaveText(momentInWords(invitation.expires_at));
  await expect(page.getByRole("main")).toContainText("Only join if you know who sent you this invitation.");

  // Opening the link has changed nothing.
  expect((await invitationWithToken(invitation.token))?.accepted_at).toBeNull();
  expect(await rolesIn(employer.organisationId)).toEqual({ [employer.id]: "admin" });
  expect(await standingOf(colleague)).toEqual({ role: null, organisations: {} });

  await page.getByRole("button", { name: "Join Joinable Works Ltd" }).click();
  await expect(page).toHaveURL("/employer?notice=organisation-joined");
  await expect(statusSaying(page, "You have joined this organisation.")).toBeVisible();
  expect(await rolesIn(employer.organisationId)).toEqual({ [employer.id]: "admin", [colleague.id]: "member" });
  expect(await standingOf(colleague)).toEqual({ role: "employer", organisations: { [employer.organisationId]: "member" } });
  expect((await invitationWithToken(invitation.token))?.accepted_at).not.toBeNull();

  // They are in the team as a member: they see who is in it and can change nothing.
  await page.goto("/employer/team");
  await expect(page.getByRole("heading", { name: "Team", level: 1 })).toBeVisible();
  await expect(personRow(page, email)).toContainText("Robin Colleague (you)");
  await expect(personRow(page, email)).toContainText("Member");
  await expect(page.getByRole("main").getByRole("button")).toHaveCount(0);

  // The admin sees them too, and the invitation is no longer waiting.
  const adminPage = await signedInAs(browser, employer);
  await adminPage.goto("/employer/team");
  await expect(personRow(adminPage, email)).toContainText("Robin Colleague");
  await expect(personRow(adminPage, email)).toContainText("Member");
  await expect(adminPage.getByRole("table", { name: "Invitations nobody has accepted yet, newest first" })).toHaveCount(0);
  await adminPage.context().close();

  // The link worked once. It says nothing more about the organisation now.
  await page.goto(link);
  await expectCannotBeUsed(page);
  await expect(page.getByRole("main")).not.toContainText("Joinable Works Ltd");
  await page.getByRole("link", { name: "Go to your start page" }).click();
  await expect(page).toHaveURL("/employer");
});

test("an invitation to be an admin makes an admin, however the address was typed", async ({ page }) => {
  const employer = await verifiedEmployer("invite-as-admin", "Second Admin Works Ltd");
  const tag = randomUUID().slice(0, 8);
  // Typed with capitals and spaces by the person inviting; the account signs in in lower case.
  const invitation = await invite(employer, employer.organisationId, `  New.Admin-${tag}@Example.Test `, "admin");
  const colleague = await createAccountAt(`new.admin-${tag}@example.test`, "Ashley Admin");

  await signIn(page, colleague.email);
  // A link copied in capitals is the same link.
  await page.goto(linkFor(invitation.token.toUpperCase()));
  await expect(page.getByRole("heading", { name: "Join Second Admin Works Ltd as an admin", level: 1 })).toBeVisible();
  await expect(detail(page, "Your role")).toContainText("Admin");
  await expect(detail(page, "Your role")).toContainText(
    "Can do everything a member can. Can also invite and remove people, change roles, and change your organisation's details and documents.",
  );

  await page.getByRole("button", { name: "Join Second Admin Works Ltd" }).click();
  await expect(page).toHaveURL("/employer?notice=organisation-joined");
  await expect(statusSaying(page, "You have joined this organisation.")).toBeVisible();
  expect(await rolesIn(employer.organisationId)).toEqual({ [employer.id]: "admin", [colleague.id]: "admin" });

  // As an admin they can invite people themselves.
  await page.goto("/employer/team");
  await expect(page.getByRole("heading", { name: "Team", level: 1 })).toBeVisible();
  await expect(personRow(page, colleague.email)).toContainText("Admin");
  await expect(page.getByRole("button", { name: "Create invitation" })).toBeVisible();
});

test("an invitation sent to another address cannot be used, and its address is never shown", async ({ page }) => {
  const employer = await verifiedEmployer("invite-wrong", "Right Address Works Ltd");
  const invitedEmail = newEmail("meant-for");
  const invitation = await invite(employer, employer.organisationId, invitedEmail);
  const invited = await createAccountAt(invitedEmail, "Robin Colleague");
  const link = linkFor(invitation.token);

  // Someone else has got hold of the link. They have an invitation of their own elsewhere.
  const other = await createAccount("not-meant-for", "Jo Other");
  const elsewhere = await verifiedEmployer("invite-elsewhere", "Somewhere Else Ltd");
  const ownInvitation = await invite(elsewhere, elsewhere.organisationId, other.email);

  await signIn(page, other.email);
  await page.goto(link);
  await expect(page.getByRole("heading", { name: "This invitation was sent to a different email address", level: 1 })).toBeVisible();
  await expect(page.getByRole("main")).toContainText(
    `You are signed in as ${other.email}. The invitation to join Right Address Works Ltd was sent to another address, so you cannot use it with this account.`,
  );
  await expect(page.getByRole("main")).toContainText(
    "Sign out, then open the invitation link again and sign in, or create an account, with the address the invitation was sent to.",
  );
  await expect(page.getByRole("button", { name: /^Join/ })).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText(invitedEmail);
  expect(await page.content()).not.toContain(invitedEmail);

  // Sent anyway, through the form on their own invitation: refused, and nobody joins anything.
  await page.goto(linkFor(ownInvitation.token));
  await expect(page.getByRole("heading", { name: "Join Somewhere Else Ltd as a member", level: 1 })).toBeVisible();
  await setHiddenField(page, "token", invitation.token);
  await page.getByRole("button", { name: "Join Somewhere Else Ltd" }).click();
  await expect(page).toHaveURL(link);
  await expect(page.getByRole("heading", { name: "This invitation was sent to a different email address", level: 1 })).toBeVisible();
  expect(await standingOf(other)).toEqual({ role: null, organisations: {} });
  expect(await rolesIn(employer.organisationId)).toEqual({ [employer.id]: "admin" });
  expect(await rolesIn(elsewhere.organisationId)).toEqual({ [elsewhere.id]: "admin" });
  expect((await invitationWithToken(invitation.token))?.accepted_at).toBeNull();
  expect((await invitationWithToken(ownInvitation.token))?.accepted_at).toBeNull();

  // The way out the page offers: sign out, open the link again, sign in with the right address.
  await page.getByRole("main").getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL("/sign-in?notice=signed-out");
  await page.goto(link);
  await expect(page).toHaveURL(`/sign-in?next=${encodeURIComponent(link)}`);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await page.getByLabel("Email address").fill(invitedEmail);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Join Right Address Works Ltd as a member", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Join Right Address Works Ltd" }).click();
  await expect(page).toHaveURL("/employer?notice=organisation-joined");
  expect(await rolesIn(employer.organisationId)).toEqual({ [employer.id]: "admin", [invited.id]: "member" });
});

test("someone who already belongs to an organisation cannot join another", async ({ page }) => {
  const employer = await verifiedEmployer("invite-second-org", "One At A Time Ltd");
  const settled = await createEmployer("invite-settled", "Already Home Ltd");
  const invitation = await invite(employer, employer.organisationId, settled.email, "admin");
  const link = linkFor(invitation.token);

  await signIn(page, settled.email);
  await page.goto(link);
  await expect(page.getByRole("heading", { name: "Join One At A Time Ltd as an admin", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Join One At A Time Ltd" }).click();
  await expect(
    alertSaying(
      page,
      "You already belong to another organisation. You can belong to one organisation at a time. Ask an admin of your organisation to remove you first, or ask to be invited at a different email address.",
    ),
  ).toBeVisible();
  await expect(page).toHaveURL(link);

  // Nothing has moved: they are where they were, and the invitation is still waiting.
  expect(await standingOf(settled)).toEqual({ role: "employer", organisations: { [settled.organisationId]: "admin" } });
  expect(await rolesIn(employer.organisationId)).toEqual({ [employer.id]: "admin" });
  expect((await invitationWithToken(invitation.token))?.accepted_at).toBeNull();
  await page.goto("/employer/team");
  await expect(personRow(page, settled.email)).toContainText("Admin");
  await expect(page.getByRole("main")).not.toContainText("One At A Time Ltd");
});

test("a student's account and a T-Placement admin's account cannot join an employer", async ({ page, browser }) => {
  const employer = await verifiedEmployer("invite-kinds", "Employers Only Ltd");
  const college = await createCollege("invite-college");
  const student = await createStudent(college);
  const platformAdmin = await createPlatformAdmin("invite-tp-admin");
  const forStudent = await invite(employer, employer.organisationId, student.email);
  const forAdmin = await invite(employer, employer.organisationId, platformAdmin.email, "admin");

  await signIn(page, student.email);
  await page.goto(linkFor(forStudent.token));
  await expect(page.getByRole("heading", { name: "Join Employers Only Ltd as a member", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Join Employers Only Ltd" }).click();
  await expect(
    alertSaying(
      page,
      "This account is already set up as a student. It cannot join this organisation. Ask to be invited at a different email address.",
    ),
  ).toBeVisible();
  expect(await standingOf(student)).toEqual({ role: "student", organisations: {} });

  const adminPage = await signedInAs(browser, platformAdmin);
  await adminPage.goto(linkFor(forAdmin.token));
  await expect(adminPage.getByRole("heading", { name: "Join Employers Only Ltd as an admin", level: 1 })).toBeVisible();
  await adminPage.getByRole("button", { name: "Join Employers Only Ltd" }).click();
  await expect(
    alertSaying(
      adminPage,
      "This account is already set up as T-Placement staff. It cannot join this organisation. Ask to be invited at a different email address.",
    ),
  ).toBeVisible();
  expect(await standingOf(platformAdmin)).toEqual({ role: "admin", organisations: {} });
  await adminPage.context().close();

  expect(await rolesIn(employer.organisationId)).toEqual({ [employer.id]: "admin" });
  expect((await invitationWithToken(forStudent.token))?.accepted_at).toBeNull();
  expect((await invitationWithToken(forAdmin.token))?.accepted_at).toBeNull();
});

test("an invitation works once: pressing Join a second time joins nobody twice", async ({ page, context }) => {
  const employer = await verifiedEmployer("invite-twice", "Only Once Works Ltd");
  const email = newEmail("twice");
  const invitation = await invite(employer, employer.organisationId, email);
  const colleague = await createAccountAt(email, "Robin Colleague");
  const link = linkFor(invitation.token);

  // The same person has the invitation open in two tabs.
  await signIn(page, email);
  await page.goto(link);
  await expect(page.getByRole("heading", { name: "Join Only Once Works Ltd as a member", level: 1 })).toBeVisible();
  const second = await context.newPage();
  await second.goto(link);
  await expect(second.getByRole("heading", { name: "Join Only Once Works Ltd as a member", level: 1 })).toBeVisible();

  await page.getByRole("button", { name: "Join Only Once Works Ltd" }).click();
  await expect(page).toHaveURL("/employer?notice=organisation-joined");
  const joined = await rolesIn(employer.organisationId);
  expect(joined).toEqual({ [employer.id]: "admin", [colleague.id]: "member" });
  const accepted = await invitationWithToken(invitation.token);

  await second.getByRole("button", { name: "Join Only Once Works Ltd" }).click();
  await expectCannotBeUsed(second);
  await expect(second).toHaveURL(link);
  expect(await rolesIn(employer.organisationId)).toEqual(joined);
  expect(await invitationWithToken(invitation.token)).toEqual(accepted);
});

test("a link that cannot be used says the same thing whatever the reason", async ({ page }) => {
  const employer = await verifiedEmployer("invite-dead-links", "Quiet Works Ltd");
  const email = newEmail("dead-links");
  const person = await createAccountAt(email, "Robin Colleague");
  // The person the invitations were sent to is looking: even they are told nothing more.
  await signIn(page, email);

  const check = async (address: string) => {
    await page.goto(address);
    await expectCannotBeUsed(page);
    await expect(page.locator("body")).not.toContainText("Quiet Works Ltd");
  };

  // No token, an empty one, things that are not tokens, and the same one given twice.
  const never = randomUUID();
  await check("/invite");
  await check("/invite?token=");
  await check("/invite?token=not-a-token");
  await check(`/invite?token=${never}'%20or%20'1'='1`);
  await check(`/invite?token=${never}&token=${never}`);
  // A token nobody ever issued.
  await check(linkFor(never));

  // Replaced: a newer invitation to the same address takes the older one's place.
  const replaced = await invite(employer, employer.organisationId, email);
  const cancelled = await invite(employer, employer.organisationId, email);
  await check(linkFor(replaced.token));

  // Cancelled. (It worked until then.)
  await page.goto(linkFor(cancelled.token));
  await expect(page.getByRole("heading", { name: "Join Quiet Works Ltd as a member", level: 1 })).toBeVisible();
  await cancelInvitation(employer, cancelled.id);
  await check(linkFor(cancelled.token));

  // Run out.
  const expired = await invite(employer, employer.organisationId, email);
  await page.goto(linkFor(expired.token));
  await expect(page.getByRole("heading", { name: "Join Quiet Works Ltd as a member", level: 1 })).toBeVisible();
  await expireInvitation(expired.id);
  await check(linkFor(expired.token));

  // The page offers a way on: with no organisation, that is "get started".
  await page.getByRole("link", { name: "Go to your start page" }).click();
  await expect(page).toHaveURL("/get-started");
  // An invitation that has run out is not offered there either.
  await expect(page.getByRole("heading", { name: "Set up your organisation", level: 1 })).toBeVisible();
  await expect(page.getByRole("main")).not.toContainText("Quiet Works Ltd");

  expect(await standingOf(person)).toEqual({ role: null, organisations: {} });
  expect(await rolesIn(employer.organisationId)).toEqual({ [employer.id]: "admin" });
});

test("an invitation that is cancelled or runs out while its page is open cannot be used", async ({ page, context }) => {
  const employer = await verifiedEmployer("invite-stale", "Too Late Works Ltd");
  const email = newEmail("too-late");
  const person = await createAccountAt(email, "Robin Colleague");
  await signIn(page, email);

  const first = await invite(employer, employer.organisationId, email);
  await page.goto(linkFor(first.token));
  await expect(page.getByRole("heading", { name: "Join Too Late Works Ltd as a member", level: 1 })).toBeVisible();
  await expireInvitation(first.id);
  await page.getByRole("button", { name: "Join Too Late Works Ltd" }).click();
  await expectCannotBeUsed(page);
  await expect(page).toHaveURL(linkFor(first.token));
  await expect(page.getByRole("main")).not.toContainText("Too Late Works Ltd");

  const second = await invite(employer, employer.organisationId, email);
  const tab = await context.newPage();
  await tab.goto(linkFor(second.token));
  await expect(tab.getByRole("heading", { name: "Join Too Late Works Ltd as a member", level: 1 })).toBeVisible();
  await cancelInvitation(employer, second.id);
  await tab.getByRole("button", { name: "Join Too Late Works Ltd" }).click();
  await expectCannotBeUsed(tab);

  expect(await standingOf(person)).toEqual({ role: null, organisations: {} });
  expect(await rolesIn(employer.organisationId)).toEqual({ [employer.id]: "admin" });
});

test("invitations from a college are worded for what they are, and lead to the holding page", async ({ page, browser }) => {
  const staffEmail = newEmail("college-staff");
  const staff = await createAccountAt(staffEmail, "Chris College");
  const [asStaff] = await inviteFromColleges(staffEmail, 1, "admin");
  const learnerEmail = newEmail("college-learner");
  await createAccountAt(learnerEmail, "Alex Student");
  const [asStudent] = await inviteFromColleges(learnerEmail, 1, "student");
  if (!asStaff || !asStudent) throw new Error("The invitations were not made");

  // A student's invitation has no role in the organisation to describe.
  const learnerPage = await signedInAs(browser, { email: learnerEmail });
  await learnerPage.goto(linkFor(asStudent.token));
  await expect(learnerPage.getByRole("heading", { name: `Join ${asStudent.organisationName} as a student`, level: 1 })).toBeVisible();
  await expect(detail(learnerPage, "Organisation")).toHaveText(asStudent.organisationName);
  await expect(detail(learnerPage, "Your role")).toHaveCount(0);
  await learnerPage.context().close();

  // A member of staff's invitation names the role, without the employers' description of it.
  await signIn(page, staffEmail);
  await page.goto(linkFor(asStaff.token));
  await expect(page.getByRole("heading", { name: `Join ${asStaff.organisationName} as an admin`, level: 1 })).toBeVisible();
  await expect(detail(page, "Your role")).toHaveText("Admin");
  await page.getByRole("button", { name: `Join ${asStaff.organisationName}` }).click();

  // Colleges' pages are not built yet.
  await expect(page).toHaveURL("/coming-soon");
  expect(await standingOf(staff)).toEqual({ role: "college", organisations: { [asStaff.organisationId]: "admin" } });
});

test("get started offers the invitations waiting for someone's address before the form", async ({ page }) => {
  const email = newEmail("several");
  const person = await createAccountAt(email, "Robin Colleague");
  const older = await verifiedEmployer("invite-older", "Older Invitation Ltd");
  const newer = await verifiedEmployer("invite-newer", "Newer Invitation Ltd");
  const quiet = await verifiedEmployer("invite-quiet", "Not Offered Ltd");
  const asMember = await invite(older, older.organisationId, email);
  const asAdmin = await invite(newer, newer.organisationId, email, "admin");
  // Not offered: one that has run out, one that was cancelled, and one for somebody else.
  const ranOut = await invite(quiet, quiet.organisationId, email);
  await expireInvitation(ranOut.id);
  const gone = await verifiedEmployer("invite-gone", "Cancelled Invitation Ltd");
  await cancelInvitation(gone, (await invite(gone, gone.organisationId, email)).id);
  const forSomeoneElse = await invite(gone, gone.organisationId, newEmail("somebody-else"));

  await signIn(page, email);
  await expect(page).toHaveURL("/get-started");
  await expect(page.getByRole("heading", { name: "Join your organisation", level: 1 })).toBeVisible();
  await expect(page.getByRole("main")).toContainText(
    "You have 2 invitations waiting. If one is from the organisation you work for, join it. Do not set the organisation up a second time.",
  );
  await expect(invitations(page)).toContainText("Only join if you know who invited you.");

  // Newest first, each saying what is offered and until when.
  await expect(invitations(page).getByRole("heading")).toHaveText(["Join Newer Invitation Ltd as an admin", "Join Older Invitation Ltd as a member"]);
  await expect(invitationCard(page, "Join Newer Invitation Ltd as an admin")).toContainText(
    `This invitation can be used until ${momentInWords(asAdmin.expires_at)}.`,
  );
  await expect(invitationCard(page, "Join Older Invitation Ltd as a member")).toContainText(
    `This invitation can be used until ${momentInWords(asMember.expires_at)}.`,
  );
  await expect(page.getByRole("main")).not.toContainText("Not Offered Ltd");
  await expect(page.getByRole("main")).not.toContainText("Cancelled Invitation Ltd");
  expect(await page.content()).not.toContain(forSomeoneElse.token);
  expect(await page.content()).not.toContain(ranOut.token);

  // Setting up a new organisation is still there, underneath.
  await expect(page.getByRole("heading", { name: "Or set up a new organisation", level: 2 })).toBeVisible();
  await expect(page.getByRole("main")).toContainText("Only do this if the organisation you work for has not invited you.");
  await expect(page.getByLabel("Organisation name")).toBeVisible();
  await expect(page.getByRole("button", { name: "Set up organisation" })).toBeVisible();

  await invitationCard(page, "Join Older Invitation Ltd as a member").getByRole("button", { name: "Join Older Invitation Ltd" }).click();
  await expect(page).toHaveURL("/employer?notice=organisation-joined");
  await expect(statusSaying(page, "You have joined this organisation.")).toBeVisible();
  expect(await standingOf(person)).toEqual({ role: "employer", organisations: { [older.organisationId]: "member" } });
  expect(await rolesIn(newer.organisationId)).toEqual({ [newer.id]: "admin" });

  // With an organisation, "get started" is behind them, and the other invitation is refused.
  await page.goto("/get-started");
  await expect(page).toHaveURL("/employer");
  await page.goto(linkFor(asAdmin.token));
  await expect(page.getByRole("heading", { name: "Join Newer Invitation Ltd as an admin", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Join Newer Invitation Ltd" }).click();
  await expect(alertSaying(page, "You already belong to another organisation.")).toBeVisible();
  expect(await standingOf(person)).toEqual({ role: "employer", organisations: { [older.organisationId]: "member" } });
});

test("an invitation cancelled while get started is open is explained, and the form is still there", async ({ page }) => {
  const email = newEmail("one-waiting");
  const person = await createAccountAt(email, "Robin Colleague");
  const employer = await verifiedEmployer("invite-withdrawn", "Changed Its Mind Ltd");
  const invitation = await invite(employer, employer.organisationId, email);

  await signIn(page, email);
  await expect(page.getByRole("heading", { name: "Join your organisation", level: 1 })).toBeVisible();
  await expect(page.getByRole("main")).toContainText(
    "You have an invitation waiting. If it is from the organisation you work for, join it. Do not set the organisation up a second time.",
  );
  await expect(page.getByRole("region", { name: "Your invitation", exact: true }).getByRole("heading")).toHaveText([
    "Join Changed Its Mind Ltd as a member",
  ]);

  await cancelInvitation(employer, invitation.id);
  await page.getByRole("button", { name: "Join Changed Its Mind Ltd" }).click();
  await expect(page).toHaveURL(linkFor(invitation.token));
  await expectCannotBeUsed(page);
  expect(await standingOf(person)).toEqual({ role: null, organisations: {} });

  // Back at the start there is nothing to join, only the form.
  await page.getByRole("link", { name: "Go to your start page" }).click();
  await expect(page).toHaveURL("/get-started");
  await expect(page.getByRole("heading", { name: "Set up your organisation", level: 1 })).toBeVisible();
  await expect(invitations(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Or set up a new organisation" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Set up organisation" })).toBeVisible();
});

test("get started shows the ten newest invitations and says so", async ({ page }) => {
  const email = newEmail("popular");
  await createAccountAt(email, "Robin Colleague");
  const made = await inviteFromColleges(email, 11);

  await signIn(page, email);
  await expect(page.getByRole("heading", { name: "Join your organisation", level: 1 })).toBeVisible();
  await expect(page.getByRole("main")).toContainText("You have more than 10 invitations waiting.");
  const newestFirst = made.toReversed();
  await expect(invitations(page).getByRole("heading")).toHaveText(
    newestFirst.slice(0, 10).map((invitation) => `Join ${invitation.organisationName} as a member`),
  );
  await expect(invitations(page)).toContainText("Only your 10 newest invitations are shown.");
  await expect(page.getByRole("main")).not.toContainText(newestFirst[10]?.organisationName ?? "the eleventh");
});

test("someone invited before they had an account signs up and is offered the organisation", async ({ page }) => {
  const employer = await verifiedEmployer("invite-newcomer", "First Day Works Ltd");
  const email = newEmail("newcomer");
  const invitation = await invite(employer, employer.organisationId, email);
  const link = linkFor(invitation.token);

  // The link asks them to sign in. They have no account, so they create one.
  await page.goto(link);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await page.getByRole("link", { name: "Create an employer account" }).click();
  await expect(page.getByRole("heading", { name: "Create an employer account" })).toBeVisible();
  await page.getByLabel("Work email address").fill(email);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();

  const confirm = await emailLink(email, "Confirm your email address");
  await page.goto(confirm.pathname + confirm.search);
  await expect(page.getByRole("heading", { name: "Confirm it is you" })).toBeVisible();
  await page.getByRole("button", { name: "Confirm my email address" }).click();
  await expect(page.getByRole("heading", { name: "Finish creating your account" })).toBeVisible();
  await page.getByLabel("Full name").fill("Morgan Newcomer");
  await page.getByLabel("Choose a password").fill(PASSWORD);
  await page.getByRole("button", { name: "Save and continue" }).click();

  // Their first page offers the organisation that invited them, above the form.
  await expect(page).toHaveURL("/get-started?notice=account-ready");
  await expect(page.getByRole("heading", { name: "Join your organisation", level: 1 })).toBeVisible();
  await expect(statusSaying(page, "Your account is ready.")).toBeVisible();
  await expect(invitations(page).getByRole("heading")).toHaveText(["Join First Day Works Ltd as a member"]);

  await page.getByRole("button", { name: "Join First Day Works Ltd" }).click();
  await expect(page).toHaveURL("/employer?notice=organisation-joined");
  await expect(statusSaying(page, "You have joined this organisation.")).toBeVisible();
  const roles = await rolesIn(employer.organisationId);
  expect(Object.values(roles).toSorted()).toEqual(["admin", "member"]);
  expect((await invitationWithToken(invitation.token))?.accepted_at).not.toBeNull();

  // The link itself still leads somewhere sensible: it has been used.
  await page.goto(link);
  await expectCannotBeUsed(page);
});

test("an address that only looks like the invited one is not offered the invitation", async ({ browser }) => {
  const employer = await verifiedEmployer("invite-lookalike", "Look Closely Works Ltd");
  const tag = randomUUID().slice(0, 8);
  const invitation = await invite(employer, employer.organisationId, `robin-${tag}@example.test`);
  // The invited address with more on the end, and with more at the start.
  const longer = await createAccountAt(`robin-${tag}@example.test.example.test`, "Robin Longer");
  const shorter = await createAccountAt(`a.robin-${tag}@example.test`, "Robin Shorter");

  for (const account of [longer, shorter]) {
    const theirs = await signedInAs(browser, account);
    await expect(theirs.getByRole("heading", { name: "Set up your organisation", level: 1 })).toBeVisible();
    await expect(theirs.getByRole("main")).not.toContainText("Look Closely Works Ltd");
    await theirs.goto(linkFor(invitation.token));
    await expect(theirs.getByRole("heading", { name: "This invitation was sent to a different email address", level: 1 })).toBeVisible();
    await expect(theirs.getByRole("button", { name: /^Join/ })).toHaveCount(0);
    await theirs.context().close();
    expect(await standingOf(account)).toEqual({ role: null, organisations: {} });
  }
  expect((await invitationWithToken(invitation.token))?.accepted_at).toBeNull();
});
