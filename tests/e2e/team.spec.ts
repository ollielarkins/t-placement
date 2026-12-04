import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { createAccountAt, createEmployer, newEmail, signIn } from "./support/people";
import {
  acceptInvitation,
  addManyInvitations,
  addManyMembers,
  alertSaying,
  cardTitled,
  dateInWords,
  expectNoAccess,
  expectPageNotFound,
  expireInvitation,
  invitationsOf,
  invite,
  leaveOrganisation,
  membersOf,
  momentInWords,
  removeColleague,
  removePlatformAdmin,
  rolesIn,
  setColleagueRole,
  setHiddenField,
  signedInAs,
  statusSaying,
  uniqueName,
  waitingInvitationsOf,
} from "./support/trust";
import { notificationsFor, sharedAdmin, verifiedEmployer } from "./support/pipeline";
import { addColleague, createPlatformAdmin, deleteAccount, setOrganisationStatus, verifyEmployer } from "./support/world";

// The team page: who is in an employer's organisation, and what its admins can do about
// it. These stories follow an admin inviting, cancelling, changing roles and removing, and
// everyone who must not be able to.

const TEAM = "/employer/team";

const people = (page: Page) => page.getByRole("table", { name: "People in your organisation, in the order they joined" });
const waiting = (page: Page) => page.getByRole("table", { name: "Invitations nobody has accepted yet, newest first" });
const personRow = (page: Page, email: string) => people(page).getByRole("row").filter({ hasText: email });
const invitationRow = (page: Page, email: string) => waiting(page).getByRole("row").filter({ hasText: email });
const newInvitation = (page: Page) => page.getByRole("region", { name: "New invitation" });
const member = (page: Page) => page.getByRole("radio", { name: /^Member/ });
const admin = (page: Page) => page.getByRole("radio", { name: /^Admin/ });

test("an organisation can invite colleagues only once it is verified, and is told so until then", async ({ page }) => {
  test.setTimeout(60_000);
  const employer = await createEmployer("team-pending", "Not Yet Works Ltd");
  await signIn(page, employer.email);
  await page.goto(TEAM);
  await expect(page.getByRole("heading", { name: "Team", level: 1 })).toBeVisible();
  await expect(page.getByText("You can invite colleagues once your organisation is verified.")).toBeVisible();
  await expect(page.getByRole("main").getByRole("link", { name: "See your organisation's checks" })).toHaveAttribute(
    "href",
    "/employer/organisation/verification",
  );
  await expect(page.getByLabel("Email address")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Create invitation" })).toHaveCount(0);
  // The database refuses too, whoever asks it.
  await expect(invite(employer, employer.organisationId, newEmail("too-soon"))).rejects.toThrow(
    "Your organisation cannot send invitations while it is not verified.",
  );

  // Once verified, the form is there.
  const admin = await sharedAdmin();
  await verifyEmployer(employer, admin);
  await page.reload();
  await expect(page.getByText("You can invite colleagues once your organisation is verified.")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Create invitation" })).toBeVisible();

  // While suspended, it is gone again, and an invitation sent before cannot be used.
  const waitingEmail = newEmail("sent-before");
  const sentBefore = await invite(employer, employer.organisationId, waitingEmail);
  await setOrganisationStatus(admin, employer.organisationId, "suspended", "Checking a complaint.");
  await page.reload();
  await expect(page.getByText("You cannot invite anyone while your organisation is suspended.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Create invitation" })).toHaveCount(0);
  await expect(invitationRow(page, waitingEmail)).toBeVisible();
  const invited = await createAccountAt(waitingEmail, "Robin Waiting");
  await expect(acceptInvitation(invited, sentBefore.token)).rejects.toThrow("This invitation is invalid or has expired.");
  expect(await rolesIn(employer.organisationId)).toEqual({ [employer.id]: "admin" });
});

test("an admin invites a colleague and is given the link to send", async ({ page, baseURL }) => {
  const employer = await verifiedEmployer("team-invite", "Invite Works Ltd");
  const email = newEmail("invited");
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);

  await signIn(page, employer.email);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Team" }).click();
  await expect(page.getByRole("heading", { name: "Team", level: 1 })).toBeVisible();
  await expect(page.getByRole("main")).toContainText("The people who can use T-Placement for Invite Works Ltd.");

  // The admin is the only person so far: marked as themselves, with nothing to press
  // beside their own name.
  const [me] = await membersOf(employer.organisationId);
  const myRow = personRow(page, employer.email);
  await expect(myRow).toContainText("Sam Tester (you)");
  await expect(myRow).toContainText("Admin");
  await expect(myRow).toContainText(dateInWords(me?.joined_at ?? ""));
  await expect(myRow.getByRole("link")).toHaveCount(0);
  await expect(page.getByText("No invitations are waiting to be accepted.")).toBeVisible();
  await expect(page.getByRole("main")).toContainText("We do not email invitations yet.");

  // Nothing typed: told what is missing.
  await page.getByRole("button", { name: "Create invitation" }).click();
  await expect(alertSaying(page, "There is a problem. Check the answers below.")).toBeVisible();
  await expect(page.getByText("Enter their email address")).toBeVisible();

  // Not an email address: said beside the box, and the role that was chosen is kept.
  await page.getByLabel("Email address").fill("robin at example.test");
  await admin(page).check();
  await page.getByRole("button", { name: "Create invitation" }).click();
  await expect(page.getByText("Enter an email address in the correct format, like name@example.com")).toBeVisible();
  await expect(page.getByLabel("Email address")).toHaveValue("robin at example.test");
  await expect(admin(page)).toBeChecked();

  // An address our own check lets through and the database does not.
  await page.getByLabel("Email address").fill(`${"a".repeat(65)}@example.test`);
  await page.getByRole("button", { name: "Create invitation" }).click();
  await expect(page.getByText("Enter a valid email address.")).toBeVisible();
  expect(await invitationsOf(employer.organisationId)).toEqual([]);

  // A real address, typed in capitals. It is stored the way people sign in: lower case.
  await page.getByLabel("Email address").fill(email.toUpperCase());
  await member(page).check();
  await page.getByRole("button", { name: "Create invitation" }).click();
  await expect(page).toHaveURL(/\/employer\/team\?invited=[0-9a-f-]{36}$/);
  const [invitation] = await invitationsOf(employer.organisationId);
  expect(invitation).toMatchObject({ email, membership_role: "member", accepted_at: null });
  const link = `${baseURL}/invite?token=${invitation?.token}`;
  const until = momentInWords(invitation?.expires_at ?? "");

  // The link to send is at the top of the page, with who it is for and how long it lasts.
  const fresh = newInvitation(page);
  await expect(fresh).toBeInViewport();
  await expect(fresh).toContainText(`The invitation for ${email} is ready`);
  await expect(fresh).toContainText(`Send this link to ${email}. It works once, only for that email address, until ${until}.`);
  await expect(fresh).toContainText("We have not emailed it. Sending it is up to you.");
  await expect(fresh.getByText(link, { exact: true })).toBeVisible();
  await fresh.getByRole("button", { name: `Copy link for ${email}` }).click();
  await expect(fresh.getByText("Copied", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link);

  // It is also in the list of invitations waiting, where it stays until it is used.
  const row = invitationRow(page, email);
  await expect(row).toContainText("Member");
  await expect(row).toContainText(until);
  await expect(row.getByText(link, { exact: true })).toBeVisible();
  await expect(row.getByRole("link", { name: `Cancel the invitation to ${email}` })).toBeVisible();
  await page.goto(TEAM);
  await expect(newInvitation(page)).toHaveCount(0);
  await expect(invitationRow(page, email).getByText(link, { exact: true })).toBeVisible();

  // The person joins: they are in the team and the invitation is no longer waiting.
  const colleague = await createAccountAt(email, "Robin Colleague");
  await acceptInvitation(colleague, invitation?.token ?? "");
  await page.goto(`${TEAM}?invited=${invitation?.id}`);
  await expect(personRow(page, email)).toContainText("Robin Colleague");
  await expect(personRow(page, email)).toContainText("Member");
  await expect(personRow(page, email).getByRole("link", { name: "Change role of Robin Colleague" })).toBeVisible();
  await expect(page.getByText("No invitations are waiting to be accepted.")).toBeVisible();
  await expect(newInvitation(page)).toHaveCount(0);
  await expect(page.getByRole("main")).not.toContainText(invitation?.token ?? "no token");
});

test("a second invitation to an address replaces the first, and someone already in the team cannot be invited", async ({ page }) => {
  const employer = await verifiedEmployer("team-again");
  const colleague = await addColleague(employer, "already-in");
  const email = newEmail("twice");
  const first = await invite(employer, employer.organisationId, email, "member");

  await signIn(page, employer.email);
  await page.goto(TEAM);
  await expect(invitationRow(page, email)).toContainText("Member");
  await expect(invitationRow(page, email)).toContainText(first.token);

  await page.getByLabel("Email address").fill(email);
  await admin(page).check();
  await page.getByRole("button", { name: "Create invitation" }).click();
  await expect(page).toHaveURL(/\/employer\/team\?invited=[0-9a-f-]{36}$/);
  const now = await waitingInvitationsOf(employer.organisationId);
  expect(now).toHaveLength(1);
  expect(now[0]?.token).not.toBe(first.token);
  expect(now[0]?.membership_role).toBe("admin");
  // One row for that address, with the new role and the new link. The old link is gone.
  await expect(invitationRow(page, email)).toHaveCount(1);
  await expect(invitationRow(page, email)).toContainText("Admin");
  await expect(invitationRow(page, email)).toContainText(now[0]?.token ?? "no token");
  await expect(page.getByRole("main")).not.toContainText(first.token);

  // Someone who is already in the organisation: said beside the box, nothing made.
  await page.getByLabel("Email address").fill(colleague.email);
  await page.getByRole("button", { name: "Create invitation" }).click();
  await expect(page.getByText("That person is already in your organisation.")).toBeVisible();
  await expect(page.getByLabel("Email address")).toHaveValue(colleague.email);
  expect(await waitingInvitationsOf(employer.organisationId)).toHaveLength(1);
});

test("an admin cancels an invitation after a step to confirm", async ({ page }) => {
  const employer = await verifiedEmployer("team-cancel");
  const email = newEmail("cancelled");
  const kept = newEmail("kept");
  const invitation = await invite(employer, employer.organisationId, email, "admin");
  await invite(employer, employer.organisationId, kept);

  await signIn(page, employer.email);
  await page.goto(TEAM);
  await invitationRow(page, email).getByRole("link", { name: `Cancel the invitation to ${email}` }).click();
  await expect(page.getByRole("heading", { name: `Cancel the invitation to ${email}?` })).toBeVisible();
  await expect(page.getByRole("main")).toContainText("Admin");
  await expect(page.getByRole("main")).toContainText(momentInWords(invitation.expires_at));
  await expect(page.getByRole("main")).toContainText(
    "The link will stop working, even if you have already sent it. You can invite them again afterwards.",
  );

  // Thinking better of it changes nothing.
  await page.getByRole("link", { name: "Keep it" }).click();
  await expect(page).toHaveURL(TEAM);
  expect(await waitingInvitationsOf(employer.organisationId)).toHaveLength(2);

  await invitationRow(page, email).getByRole("link", { name: `Cancel the invitation to ${email}` }).click();
  await expect(page.getByRole("heading", { name: `Cancel the invitation to ${email}?` })).toBeVisible();
  await page.getByRole("button", { name: "Cancel this invitation" }).click();
  await expect(page).toHaveURL(`${TEAM}?notice=invitation-cancelled`);
  await expect(statusSaying(page, "The invitation has been cancelled. Its link no longer works.")).toBeVisible();
  await expect(invitationRow(page, email)).toHaveCount(0);
  await expect(invitationRow(page, kept)).toHaveCount(1);
  expect((await waitingInvitationsOf(employer.organisationId)).map((row) => row.email)).toEqual([kept]);

  // Its own page has gone with it.
  await page.goto(`${TEAM}/invitations/${invitation.id}/cancel`);
  await expectPageNotFound(page);
});

test("an invitation that has run out says so, and one that has been accepted cannot be cancelled", async ({ page }) => {
  const employer = await verifiedEmployer("team-expired");
  const expiredEmail = newEmail("ran-out");
  const expired = await invite(employer, employer.organisationId, expiredEmail);
  await expireInvitation(expired.id);
  const acceptedEmail = newEmail("accepting");
  const open = await invite(employer, employer.organisationId, acceptedEmail);

  await signIn(page, employer.email);
  await page.goto(TEAM);
  const row = invitationRow(page, expiredEmail);
  const ranOut = momentInWords((await invitationsOf(employer.organisationId)).find((each) => each.id === expired.id)?.expires_at ?? "");
  await expect(row).toContainText(`Expired on ${ranOut}`);
  await expect(row).toContainText("This link no longer works. Invite them again to make a new one.");
  await expect(row).not.toContainText(expired.token);
  await expect(row.getByRole("button")).toHaveCount(0);

  // The other invitation is accepted while the admin has its cancel page open.
  const cancelOpen = await page.context().newPage();
  await cancelOpen.goto(`${TEAM}/invitations/${open.id}/cancel`);
  await expect(cancelOpen.getByRole("heading", { name: `Cancel the invitation to ${acceptedEmail}?` })).toBeVisible();
  await acceptInvitation(await createAccountAt(acceptedEmail, "Ashley Accepting"), open.token);
  await cancelOpen.getByRole("button", { name: "Cancel this invitation" }).click();
  await expect(alertSaying(cancelOpen, "This invitation has already been accepted.")).toBeVisible();
  expect(Object.values(await rolesIn(employer.organisationId))).toEqual(["admin", "member"]);
  // Opened afresh, the page says the same and offers nothing to press.
  await cancelOpen.goto(`${TEAM}/invitations/${open.id}/cancel`);
  await expect(cancelOpen.getByRole("heading", { name: "This invitation has already been accepted" })).toBeVisible();
  await expect(cancelOpen.getByRole("main")).toContainText(`${acceptedEmail} has joined Test Engineering Ltd`);
  await expect(cancelOpen.getByRole("button", { name: "Cancel this invitation" })).toHaveCount(0);
  await cancelOpen.close();

  // The one that ran out can be taken off the list.
  await row.getByRole("link", { name: `Cancel the invitation to ${expiredEmail}` }).click();
  await expect(page.getByRole("heading", { name: `Cancel the invitation to ${expiredEmail}?` })).toBeVisible();
  await expect(page.getByRole("main")).toContainText("The link has already stopped working. Cancelling takes the invitation off your list.");
  await page.getByRole("button", { name: "Cancel this invitation" }).click();
  await expect(page).toHaveURL(`${TEAM}?notice=invitation-cancelled`);
  expect(await waitingInvitationsOf(employer.organisationId)).toEqual([]);
});

test("with 100 invitations waiting, no more can be made until one is cancelled", async ({ page }) => {
  const employer = await verifiedEmployer("team-full");
  await addManyInvitations(employer.organisationId, employer, 100);
  const email = newEmail("one-too-many");

  await signIn(page, employer.email);
  await page.goto(TEAM);
  await expect(waiting(page).getByRole("row")).toHaveCount(101);

  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Create invitation" }).click();
  await expect(alertSaying(page, "You have 100 invitations waiting. Cancel some before sending more.")).toBeVisible();
  await expect(page.getByLabel("Email address")).toHaveValue(email);
  expect(await waitingInvitationsOf(employer.organisationId)).toHaveLength(100);

  await waiting(page).getByRole("link", { name: /^Cancel the invitation to waiting-/ }).first().click();
  await expect(page.getByRole("heading", { name: /^Cancel the invitation to waiting-/ })).toBeVisible();
  await page.getByRole("button", { name: "Cancel this invitation" }).click();
  await expect(page).toHaveURL(`${TEAM}?notice=invitation-cancelled`);

  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Create invitation" }).click();
  await expect(newInvitation(page)).toContainText(`The invitation for ${email} is ready`);
  expect(await waitingInvitationsOf(employer.organisationId)).toHaveLength(100);
});

test("an admin makes a colleague an admin, and a member again", async ({ page, browser }) => {
  const employer = await verifiedEmployer("team-roles");
  const colleague = await addColleague(employer, "promoted");

  await signIn(page, employer.email);
  await page.goto(TEAM);
  await personRow(page, colleague.email).getByRole("link", { name: "Change role of Robin Colleague" }).click();
  await expect(page.getByRole("heading", { name: "Change the role of Robin Colleague" })).toBeVisible();
  await expect(page.getByRole("main")).toContainText(colleague.email);
  await expect(member(page)).toBeChecked();
  await admin(page).check();
  await page.getByRole("button", { name: "Save role" }).click();
  await expect(page).toHaveURL(`${TEAM}?notice=role-saved`);
  await expect(statusSaying(page, "Their role has been saved.")).toBeVisible();
  await expect(personRow(page, colleague.email)).toContainText("Admin");
  expect(await rolesIn(employer.organisationId)).toEqual({ [employer.id]: "admin", [colleague.id]: "admin" });

  // The colleague can now do what admins do.
  const colleaguePage = await signedInAs(browser, colleague);
  await colleaguePage.goto(TEAM);
  await expect(colleaguePage.getByRole("button", { name: "Create invitation" })).toBeVisible();
  await expect(personRow(colleaguePage, employer.email).getByRole("link", { name: "Change role of Sam Tester" })).toBeVisible();

  // And a member again.
  await personRow(page, colleague.email).getByRole("link", { name: "Change role of Robin Colleague" }).click();
  await expect(page.getByRole("heading", { name: "Change the role of Robin Colleague" })).toBeVisible();
  await expect(admin(page)).toBeChecked();
  await member(page).check();
  await page.getByRole("button", { name: "Save role" }).click();
  await expect(page).toHaveURL(`${TEAM}?notice=role-saved`);
  await expect(personRow(page, colleague.email)).toContainText("Member");
  expect(await rolesIn(employer.organisationId)).toEqual({ [employer.id]: "admin", [colleague.id]: "member" });
  await colleaguePage.reload();
  await expect(colleaguePage.getByRole("heading", { name: "Team", level: 1 })).toBeVisible();
  await expect(colleaguePage.getByRole("button", { name: "Create invitation" })).toHaveCount(0);
  await colleaguePage.context().close();
});

test("nobody changes their own role or removes themselves", async ({ page }) => {
  const employer = await verifiedEmployer("team-self");
  const colleague = await addColleague(employer, "the-other-one");

  await signIn(page, employer.email);
  await page.goto(`${TEAM}/members/${employer.id}/role`);
  await expect(page.getByRole("heading", { name: "You cannot change your own role" })).toBeVisible();
  await expect(page.getByRole("main")).toContainText("Ask another admin of Test Engineering Ltd to change it.");
  await expect(page.getByRole("main").getByRole("button")).toHaveCount(0);
  await page.goto(`${TEAM}/members/${employer.id}/remove`);
  await expect(page.getByRole("heading", { name: "You cannot remove yourself" })).toBeVisible();
  await expect(page.getByRole("main").getByRole("button")).toHaveCount(0);

  // Sent anyway, through a colleague's form: the database's own message for the role,
  // and ours for removing (the database would quietly remove nobody).
  await page.goto(`${TEAM}/members/${colleague.id}/role`);
  await expect(page.getByRole("heading", { name: "Change the role of Robin Colleague" })).toBeVisible();
  await setHiddenField(page, "user_id", employer.id);
  await page.getByRole("button", { name: "Save role" }).click();
  await expect(alertSaying(page, "You cannot change your own role.")).toBeVisible();

  await page.goto(`${TEAM}/members/${colleague.id}/remove`);
  await expect(page.getByRole("heading", { name: /^Remove Robin Colleague/ })).toBeVisible();
  await setHiddenField(page, "user_id", employer.id);
  await page.getByRole("button", { name: "Remove from organisation" }).click();
  await expect(alertSaying(page, "You cannot remove yourself. Ask another admin to remove you.")).toBeVisible();

  expect(await rolesIn(employer.organisationId)).toEqual({ [employer.id]: "admin", [colleague.id]: "member" });
});

test("an admin removes a colleague, who loses access at once", async ({ page, browser }) => {
  const employer = await verifiedEmployer("team-remove", "Removal Works Ltd");
  const colleague = await addColleague(employer, "leaver");
  const colleaguePage = await signedInAs(browser, colleague);
  await colleaguePage.goto(TEAM);
  await expect(colleaguePage.getByRole("heading", { name: "Team", level: 1 })).toBeVisible();

  await signIn(page, employer.email);
  await page.goto(TEAM);
  await personRow(page, colleague.email).getByRole("link", { name: "Remove Robin Colleague" }).click();
  await expect(page.getByRole("heading", { name: "Remove Robin Colleague from Removal Works Ltd?" })).toBeVisible();
  await expect(page.getByRole("main")).toContainText(colleague.email);
  await expect(page.getByRole("main")).toContainText(
    "They will no longer be able to see or change anything that belongs to Removal Works Ltd: its listings, applications, placements and messages.",
  );
  await expect(page.getByRole("main")).toContainText("Their account stays open, and you can invite them again.");

  // Thinking better of it changes nothing.
  await page.getByRole("main").getByRole("link", { name: "Cancel" }).click();
  await expect(page).toHaveURL(TEAM);
  expect(Object.keys(await rolesIn(employer.organisationId))).toHaveLength(2);

  await personRow(page, colleague.email).getByRole("link", { name: "Remove Robin Colleague" }).click();
  await expect(page.getByRole("heading", { name: "Remove Robin Colleague from Removal Works Ltd?" })).toBeVisible();
  await page.getByRole("button", { name: "Remove from organisation" }).click();
  await expect(page).toHaveURL(`${TEAM}?notice=member-removed`);
  await expect(statusSaying(page, "They have been removed from your organisation.")).toBeVisible();
  await expect(personRow(page, colleague.email)).toHaveCount(0);
  await expect(personRow(page, employer.email)).toHaveCount(1);
  expect(await rolesIn(employer.organisationId)).toEqual({ [employer.id]: "admin" });

  // The colleague's next page: they have an account and no organisation.
  await colleaguePage.goto(TEAM);
  await expect(colleaguePage).toHaveURL("/get-started");
  await colleaguePage.goto("/employer");
  await expect(colleaguePage).toHaveURL("/get-started");
  await colleaguePage.context().close();

  // Their pages on the team have gone.
  await page.goto(`${TEAM}/members/${colleague.id}/remove`);
  await expectPageNotFound(page);
  await page.goto(`${TEAM}/members/${colleague.id}/role`);
  await expectPageNotFound(page);
});

test("someone leaves their organisation after a step to confirm, but not its only admin while others are in it", async ({
  page,
  browser,
}) => {
  const tpAdmin = await createPlatformAdmin("tp-admin-leaving");
  const employer = await verifiedEmployer("team-leave", "Leaving Works Ltd");
  const toldOfNoAdmin = () => notificationsFor(tpAdmin.id, "organisation_without_admin", { organisation_id: employer.organisationId });
  const colleague = await addColleague(employer, "leaving");
  const staying = await addColleague(employer, "staying", "member", "Sam Staying");

  // The only admin is told what to do first, and given nothing to press. The database
  // refuses them too.
  await signIn(page, employer.email);
  await page.goto(TEAM);
  await page.getByRole("link", { name: "Leave this organisation" }).click();
  await expect(page).toHaveURL(`${TEAM}/leave`);
  await expect(page.getByRole("heading", { name: "You cannot leave yet" })).toBeVisible();
  await expect(page.getByRole("main")).toContainText(
    "You are the only admin of Leaving Works Ltd, and an organisation always needs at least one. Make a colleague an admin first, then you can leave.",
  );
  await expect(page.getByRole("main").getByRole("button")).toHaveCount(0);
  await expect(leaveOrganisation(employer, employer.organisationId)).rejects.toThrow("An organisation needs at least one admin.");

  // A plain member leaves.
  const colleaguePage = await signedInAs(browser, colleague);
  await colleaguePage.goto(TEAM);
  await colleaguePage.getByRole("link", { name: "Leave this organisation" }).click();
  await expect(colleaguePage.getByRole("heading", { name: "Leave Leaving Works Ltd?" })).toBeVisible();
  await expect(colleaguePage.getByRole("main")).toContainText(
    "You will no longer be able to see or change anything that belongs to Leaving Works Ltd: its listings, applications, placements and messages. What you have already done for it stays.",
  );
  await expect(colleaguePage.getByRole("main")).not.toContainText("Invitations you sent");

  // Thinking better of it changes nothing.
  await colleaguePage.getByRole("main").getByRole("link", { name: "Cancel" }).click();
  await expect(colleaguePage).toHaveURL(TEAM);
  expect(Object.keys(await rolesIn(employer.organisationId))).toHaveLength(3);

  await colleaguePage.getByRole("link", { name: "Leave this organisation" }).click();
  await colleaguePage.getByRole("button", { name: "Leave organisation" }).click();
  await expect(colleaguePage).toHaveURL("/get-started?notice=organisation-left");
  await expect(statusSaying(colleaguePage, "You have left your organisation. Your account is still open.")).toBeVisible();
  await expect(colleaguePage.getByRole("heading", { name: "Set up your organisation" })).toBeVisible();
  expect(await rolesIn(employer.organisationId)).toEqual({ [employer.id]: "admin", [staying.id]: "member" });
  for (const path of ["/employer", TEAM, `${TEAM}/leave`]) {
    await colleaguePage.goto(path);
    await expect(colleaguePage).toHaveURL("/get-started");
  }
  await colleaguePage.context().close();

  // With two admins, each is offered the form. An admin who leaves takes the invitations
  // they sent with them. Whoever presses second is then the only admin, and is refused.
  const second = await addColleague(employer, "second-admin", "admin", "Ashley Second");
  const invitation = await invite(second, employer.organisationId, newEmail("left-behind"));
  await page.goto(`${TEAM}/leave`);
  await expect(page.getByRole("heading", { name: "Leave Leaving Works Ltd?" })).toBeVisible();
  await expect(page.getByRole("main")).toContainText("Invitations you sent that nobody has accepted will stop working.");
  await leaveOrganisation(second, employer.organisationId);
  expect((await invitationsOf(employer.organisationId)).map((row) => row.id)).not.toContain(invitation.id);
  await page.getByRole("button", { name: "Leave organisation" }).click();
  await expect(alertSaying(page, "An organisation needs at least one admin.")).toBeVisible();
  expect(await rolesIn(employer.organisationId)).toEqual({ [employer.id]: "admin", [staying.id]: "member" });

  // Once nobody else is in it, the last person can leave: nobody is kept in an organisation.
  // They are told what that leaves behind, and T-Placement is told.
  await leaveOrganisation(staying, employer.organisationId);
  await page.goto(`${TEAM}/leave`);
  await expect(page.getByRole("heading", { name: "Leave Leaving Works Ltd?" })).toBeVisible();
  await expect(page.getByRole("main")).toContainText(
    "You are the only person in Leaving Works Ltd, so nobody will be left to look after it. Its listings stay as they are until T-Placement looks at it, so close any that students should no longer apply to first. T-Placement will be told.",
  );
  await page.getByRole("button", { name: "Leave organisation" }).click();
  await expect(page).toHaveURL("/get-started?notice=organisation-left");
  await expect(page.getByRole("heading", { name: "Set up your organisation" })).toBeVisible();
  expect(await rolesIn(employer.organisationId)).toEqual({});
  expect(await toldOfNoAdmin()).toEqual({ total: 1, unread: 1 });
});

test("removing someone who has already gone says that nobody was removed", async ({ page }) => {
  const employer = await verifiedEmployer("team-gone");
  const secondAdmin = await addColleague(employer, "second-admin", "admin", "Ashley Second");
  const colleague = await addColleague(employer, "already-gone");

  await signIn(page, employer.email);
  const removeForm = page;
  await removeForm.goto(`${TEAM}/members/${colleague.id}/remove`);
  await expect(removeForm.getByRole("heading", { name: /^Remove Robin Colleague/ })).toBeVisible();
  const roleForm = await page.context().newPage();
  await roleForm.goto(`${TEAM}/members/${colleague.id}/role`);
  await admin(roleForm).check();

  // The other admin removes them first.
  await removeColleague(secondAdmin, employer.organisationId, colleague);

  await removeForm.getByRole("button", { name: "Remove from organisation" }).click();
  await expect(
    alertSaying(removeForm, "Nobody was removed. That person may have left already. Go back to the team and check."),
  ).toBeVisible();
  await roleForm.getByRole("button", { name: "Save role" }).click();
  await expect(alertSaying(roleForm, "That person is not in your organisation.")).toBeVisible();
  expect(await rolesIn(employer.organisationId)).toEqual({ [employer.id]: "admin", [secondAdmin.id]: "admin" });
});

test("a member who is not an admin sees the team and can change nothing", async ({ page }) => {
  const employer = await verifiedEmployer("team-member-view");
  const plain = await addColleague(employer, "plain-member");
  const other = await addColleague(employer, "other-member", "member", "Ashley Other");
  const invitation = await invite(employer, employer.organisationId, newEmail("not-shown"));

  await signIn(page, plain.email);
  await page.goto(TEAM);
  await expect(page.getByRole("heading", { name: "Team", level: 1 })).toBeVisible();

  // Everyone in the organisation, with the address each signs in with and their role.
  await expect(personRow(page, employer.email)).toContainText("Sam Tester");
  await expect(personRow(page, employer.email)).toContainText("Admin");
  await expect(personRow(page, plain.email)).toContainText("Robin Colleague (you)");
  await expect(personRow(page, plain.email)).toContainText("Member");
  await expect(personRow(page, other.email)).toContainText("Ashley Other");
  await expect(people(page).getByText("(you)")).toHaveCount(1);

  // Told who can change things, and given nothing to press but the way out.
  await expect(page.getByText("Only your organisation's admins can invite people, change roles and remove people")).toBeVisible();
  await expect(page.getByRole("main").getByRole("button")).toHaveCount(0);
  await expect(page.getByRole("main").getByRole("link")).toHaveText(["Leave this organisation"]);
  await expect(page.getByRole("columnheader", { name: "Action" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Invite someone" })).toHaveCount(0);

  // Invitations are for admins: neither the address nor the link is on the page.
  await expect(page.getByRole("heading", { name: "Invitations waiting" })).toHaveCount(0);
  await expect(page.getByRole("main")).not.toContainText(invitation.email);
  await expect(page.getByRole("main")).not.toContainText(invitation.token);
  await page.goto(`${TEAM}?invited=${invitation.id}`);
  await expect(page.getByRole("heading", { name: "Team", level: 1 })).toBeVisible();
  await expect(newInvitation(page)).toHaveCount(0);
  await expect(page.getByRole("main")).not.toContainText(invitation.token);

  // The pages with the forms on are closed to them.
  for (const path of [`/members/${other.id}/role`, `/members/${other.id}/remove`, `/invitations/${invitation.id}/cancel`]) {
    await page.goto(TEAM + path);
    await expectNoAccess(page);
  }
});

test("an organisation that has lost its only admin: its member is told, and T-Placement makes them its admin", async ({
  page,
  browser,
}) => {
  const tpAdmin = await createPlatformAdmin("tp-admin-no-admin");
  const name = uniqueName("No Admin Works");
  const employer = await verifiedEmployer("team-no-admin", name);
  const toldOfNoAdmin = () => notificationsFor(tpAdmin.id, "organisation_without_admin", { organisation_id: employer.organisationId });
  const plain = await addColleague(employer, "no-admin-member");
  const leaver = await addColleague(employer, "no-admin-leaver", "member", "Lee Leaving");
  // T-Placement deletes the only admin's account. The organisation and its members stay, and
  // T-Placement's admins are told.
  await deleteAccount(employer);
  expect(await toldOfNoAdmin()).toEqual({ total: 1, unread: 1 });

  // A member can still leave: nobody is kept in an organisation. T-Placement has been told
  // already, and is not told again.
  const leaverPage = await signedInAs(browser, leaver);
  await leaverPage.goto(`${TEAM}/leave`);
  await expect(leaverPage.getByRole("heading", { name: `Leave ${name}?` })).toBeVisible();
  await leaverPage.getByRole("button", { name: "Leave organisation" }).click();
  await expect(leaverPage).toHaveURL("/get-started?notice=organisation-left");
  await leaverPage.context().close();
  expect(await rolesIn(employer.organisationId)).toEqual({ [plain.id]: "member" });
  expect(await toldOfNoAdmin()).toEqual({ total: 1, unread: 1 });

  await signIn(page, plain.email);
  await page.goto(TEAM);
  await expect(personRow(page, plain.email)).toContainText("Robin Colleague (you)");
  await expect(personRow(page, employer.email)).toHaveCount(0);
  await expect(page.getByText("Only your organisation's admins can invite people, change roles and remove people")).toBeVisible();
  await expect(page.getByText(/has no admin at the moment/)).toHaveText(
    `${name} has no admin at the moment, and T-Placement has been told. If you should be its admin, email contact@tplacement.co.uk.`,
  );
  await expect(page.getByRole("main").getByRole("link")).toHaveText(["contact@tplacement.co.uk", "Leave this organisation"]);
  await expect(page.getByRole("main").getByRole("link", { name: "contact@tplacement.co.uk" })).toHaveAttribute(
    "href",
    "mailto:contact@tplacement.co.uk",
  );

  // The admin follows the notification to the employer's page and makes the member its admin.
  const adminPage = await signedInAs(browser, tpAdmin);
  await adminPage.goto("/notifications");
  const told = adminPage.getByRole("listitem").filter({ hasText: `${name} has no admin. Nobody there can invite people or change roles.` });
  await told.getByRole("button", { name: "View employer" }).click();
  await expect(adminPage).toHaveURL(`/admin/employers/${employer.organisationId}`);
  const peopleCard = cardTitled(adminPage, "People");
  await expect(peopleCard).toContainText("This organisation has no admin");
  await peopleCard.getByRole("row").filter({ hasText: plain.email }).getByRole("button", { name: "Make admin" }).click();
  await expect(adminPage).toHaveURL(`/admin/employers/${employer.organisationId}?notice=member-made-admin#people`);
  await expect(statusSaying(adminPage, "That person is now an admin of this organisation")).toBeVisible();
  await expect(peopleCard).not.toContainText("This organisation has no admin");
  await expect(peopleCard.getByRole("button", { name: "Make admin" })).toHaveCount(0);
  expect(await rolesIn(employer.organisationId)).toEqual({ [plain.id]: "admin" });
  await adminPage.context().close();

  // The member now runs the organisation.
  await page.reload();
  await expect(page.getByRole("heading", { name: "Invite someone" })).toBeVisible();
  await expect(page.getByText(/has no admin at the moment/)).toHaveCount(0);
});

test("only T-Placement's admins make someone an organisation's admin, and only someone in it", async ({ page }) => {
  const tpAdmin = await createPlatformAdmin("tp-admin-make-admin");
  const employer = await verifiedEmployer("make-admin-mine");
  const plain = await addColleague(employer, "make-admin-member");
  const other = await verifiedEmployer("make-admin-other");
  await deleteAccount(employer);

  // A form sent for someone in another organisation changes nothing there or here.
  await signIn(page, tpAdmin.email);
  await page.goto(`/admin/employers/${employer.organisationId}`);
  const row = cardTitled(page, "People").getByRole("row").filter({ hasText: plain.email });
  await row.locator('input[type="hidden"][name="user_id"]').evaluate((input, next) => {
    (input as HTMLInputElement).value = next;
  }, other.id);
  await row.getByRole("button", { name: "Make admin" }).click();
  await expect(alertSaying(page, "That person is not in your organisation.")).toBeVisible();
  expect(await rolesIn(employer.organisationId)).toEqual({ [plain.id]: "member" });
  expect(await rolesIn(other.organisationId)).toEqual({ [other.id]: "admin" });

  // Someone who stops being an admin while the page is open is turned away when they press.
  await page.reload();
  await removePlatformAdmin(tpAdmin);
  await cardTitled(page, "People").getByRole("button", { name: "Make admin" }).click();
  await expectNoAccess(page);
  expect(await rolesIn(employer.organisationId)).toEqual({ [plain.id]: "member" });

  // And the organisation's own member is not let in.
  await page.context().clearCookies();
  await signIn(page, plain.email);
  await page.goto(`/admin/employers/${employer.organisationId}`);
  await expectNoAccess(page);
});

test("someone who stops being an admin while a form is open is refused when they send it", async ({ page }) => {
  const employer = await verifiedEmployer("team-demoted");
  const colleague = await addColleague(employer, "second-admin", "admin");
  const bystander = await addColleague(employer, "bystander", "member", "Ashley Bystander");
  const invitation = await invite(employer, employer.organisationId, newEmail("still-waiting"));
  const neverInvited = newEmail("never-invited");

  // Four forms open at once, each on its own tab, while still an admin.
  await signIn(page, colleague.email);
  const inviteForm = page;
  await inviteForm.goto(TEAM);
  await inviteForm.getByLabel("Email address").fill(neverInvited);

  const roleForm = await page.context().newPage();
  await roleForm.goto(`${TEAM}/members/${bystander.id}/role`);
  await expect(roleForm.getByRole("heading", { name: "Change the role of Ashley Bystander" })).toBeVisible();
  await admin(roleForm).check();

  const removeForm = await page.context().newPage();
  await removeForm.goto(`${TEAM}/members/${bystander.id}/remove`);
  await expect(removeForm.getByRole("heading", { name: /^Remove Ashley Bystander/ })).toBeVisible();

  const cancelForm = await page.context().newPage();
  await cancelForm.goto(`${TEAM}/invitations/${invitation.id}/cancel`);
  await expect(cancelForm.getByRole("heading", { name: /^Cancel the invitation to/ })).toBeVisible();

  await setColleagueRole(employer, employer.organisationId, colleague, "member");

  await inviteForm.getByRole("button", { name: "Create invitation" }).click();
  await expect(alertSaying(inviteForm, "Only your organisation's admins can invite people.")).toBeVisible();
  await roleForm.getByRole("button", { name: "Save role" }).click();
  await expect(alertSaying(roleForm, "Only your organisation's admins can change roles.")).toBeVisible();
  await removeForm.getByRole("button", { name: "Remove from organisation" }).click();
  await expect(alertSaying(removeForm, "Only your organisation's admins can remove people.")).toBeVisible();
  await cancelForm.getByRole("button", { name: "Cancel this invitation" }).click();
  await expect(alertSaying(cancelForm, "Only your organisation's admins can cancel invitations.")).toBeVisible();

  // Nothing changed.
  expect(await rolesIn(employer.organisationId)).toEqual({
    [employer.id]: "admin",
    [colleague.id]: "member",
    [bystander.id]: "member",
  });
  expect((await waitingInvitationsOf(employer.organisationId)).map((row) => row.id)).toEqual([invitation.id]);
});

test("another employer cannot see or change an organisation's team", async ({ page }) => {
  const [owner, other] = await Promise.all([
    verifiedEmployer("team-owner", "Owner Works Ltd"),
    verifiedEmployer("team-other", "Other Works Ltd"),
  ]);
  const [theirMember, myMember] = await Promise.all([
    addColleague(owner, "their-member", "member", "Jordan Theirs"),
    addColleague(other, "my-member"),
  ]);
  const theirInvitation = await invite(owner, owner.organisationId, newEmail("their-invitation"));
  const myInvitation = await invite(other, other.organisationId, newEmail("my-invitation"));

  await signIn(page, other.email);
  await page.goto(TEAM);
  await expect(page.getByRole("heading", { name: "Team", level: 1 })).toBeVisible();
  for (const hidden of [owner.email, theirMember.email, "Jordan Theirs", theirInvitation.email, theirInvitation.token]) {
    await expect(page.getByRole("main")).not.toContainText(hidden);
  }

  // The other organisation's people and invitations do not exist as far as this one can tell.
  for (const path of [
    `/members/${theirMember.id}/role`,
    `/members/${theirMember.id}/remove`,
    `/members/${owner.id}/role`,
    `/invitations/${theirInvitation.id}/cancel`,
    `/members/${randomUUID()}/role`,
    `/members/${randomUUID()}/remove`,
    `/invitations/${randomUUID()}/cancel`,
    "/members/not-an-id/role",
    "/members/not-an-id/remove",
    "/invitations/not-an-id/cancel",
  ]) {
    await page.goto(TEAM + path);
    await expectPageNotFound(page);
  }
  await page.goto(`${TEAM}?invited=${theirInvitation.id}`);
  await expect(page.getByRole("heading", { name: "Team", level: 1 })).toBeVisible();
  await expect(newInvitation(page)).toHaveCount(0);
  await expect(page.getByRole("main")).not.toContainText(theirInvitation.token);

  // Sending the other organisation's ids through this organisation's own forms changes nothing.
  await page.goto(`${TEAM}/members/${myMember.id}/role`);
  await expect(page.getByRole("heading", { name: "Change the role of Robin Colleague" })).toBeVisible();
  await setHiddenField(page, "user_id", theirMember.id);
  await admin(page).check();
  await page.getByRole("button", { name: "Save role" }).click();
  await expect(alertSaying(page, "That person is not in your organisation.")).toBeVisible();

  await page.goto(`${TEAM}/members/${myMember.id}/remove`);
  await expect(page.getByRole("heading", { name: /^Remove Robin Colleague/ })).toBeVisible();
  await setHiddenField(page, "user_id", theirMember.id);
  await page.getByRole("button", { name: "Remove from organisation" }).click();
  await expect(alertSaying(page, "Nobody was removed.")).toBeVisible();

  await page.goto(`${TEAM}/invitations/${myInvitation.id}/cancel`);
  await expect(page.getByRole("heading", { name: /^Cancel the invitation to/ })).toBeVisible();
  await setHiddenField(page, "invitation_id", theirInvitation.id);
  await page.getByRole("button", { name: "Cancel this invitation" }).click();
  await expect(alertSaying(page, "That invitation no longer exists. It may have been cancelled already.")).toBeVisible();

  // Leaving only ever takes someone out of their own organisation.
  await expect(leaveOrganisation(myMember, owner.organisationId)).rejects.toThrow("You are not in that organisation.");

  expect(await rolesIn(owner.organisationId)).toEqual({ [owner.id]: "admin", [theirMember.id]: "member" });
  expect(await rolesIn(other.organisationId)).toEqual({ [other.id]: "admin", [myMember.id]: "member" });
  expect((await waitingInvitationsOf(owner.organisationId)).map((row) => row.id)).toEqual([theirInvitation.id]);
  expect((await waitingInvitationsOf(other.organisationId)).map((row) => row.id)).toEqual([myInvitation.id]);
});

test("a long team is shown 50 to a page", async ({ page }) => {
  const employer = await verifiedEmployer("team-paged");
  const crowd = await addManyMembers(employer.organisationId, 51);
  const last = crowd[50];

  await signIn(page, employer.email);
  await page.goto(TEAM);
  await expect(page.getByRole("heading", { name: "Team", level: 1 })).toBeVisible();
  await expect(people(page).getByRole("row")).toHaveCount(51);
  await expect(personRow(page, employer.email)).toContainText("(you)");
  await expect(page.getByText("Showing 1 to 50 of 52 people")).toBeVisible();
  await expect(page.getByRole("link", { name: "Previous page" })).toHaveCount(0);

  await page.getByRole("link", { name: "Next page" }).click();
  await expect(page).toHaveURL(`${TEAM}?page=2`);
  await expect(page.getByText("Showing 51 to 52 of 52 people")).toBeVisible();
  await expect(people(page).getByRole("row")).toHaveCount(3);
  await expect(personRow(page, last?.email ?? "nobody")).toContainText("Crowd Member 51");
  await expect(page.getByRole("link", { name: "Next page" })).toHaveCount(0);

  // Someone on the second page can be changed like anyone else.
  await personRow(page, last?.email ?? "nobody").getByRole("link", { name: "Change role of Crowd Member 51" }).click();
  await expect(page.getByRole("heading", { name: "Change the role of Crowd Member 51" })).toBeVisible();
  await admin(page).check();
  await page.getByRole("button", { name: "Save role" }).click();
  await expect(page).toHaveURL(`${TEAM}?notice=role-saved`);
  await page.goto(`${TEAM}?page=2`);
  await expect(personRow(page, last?.email ?? "nobody")).toContainText("Admin");

  // A page past the end goes back to the start.
  await page.goto(`${TEAM}?page=9`);
  await expect(page).toHaveURL(TEAM);
  await expect(page.getByText("Showing 1 to 50 of 52 people")).toBeVisible();
});

test("a signed-out visitor is sent to sign in", async ({ page }) => {
  const employer = await verifiedEmployer("team-signed-out");
  const colleague = await addColleague(employer, "seen-by-nobody");
  const invitation = await invite(employer, employer.organisationId, newEmail("unseen"));

  for (const path of [
    TEAM,
    `${TEAM}/members/${colleague.id}/role`,
    `${TEAM}/members/${colleague.id}/remove`,
    `${TEAM}/invitations/${invitation.id}/cancel`,
    `${TEAM}/leave`,
  ]) {
    await page.goto(path);
    await expect(page).toHaveURL(`/sign-in?next=${encodeURIComponent(path)}`);
  }
});

test("someone with an account and no organisation is sent to set one up", async ({ page }) => {
  const employer = await verifiedEmployer("team-no-org");
  const colleague = await addColleague(employer, "soon-removed");
  await removeColleague(employer, employer.organisationId, colleague);

  await signIn(page, colleague.email);
  for (const path of [TEAM, `${TEAM}/members/${employer.id}/role`, `${TEAM}/members/${employer.id}/remove`, `${TEAM}/leave`]) {
    await page.goto(path);
    await expect(page).toHaveURL("/get-started");
  }
});
