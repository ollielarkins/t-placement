import { expect, test, type Page } from "@playwright/test";
import { createAccountAt, createEmployer, newEmail, PASSWORD, signIn } from "./support/people";
import { verifiedEmployer } from "./support/pipeline";
import {
  alertSaying,
  cancelInvitation,
  invitationWithToken,
  invite,
  momentInWords,
  rolesIn,
  standingOf,
  statusSaying,
} from "./support/trust";

// Joining by invitation with JavaScript switched off (see playwright.config.ts): the
// invitation page and the invitations on "get started" have to work as plain web forms.

const linkFor = (token: string) => `/invite?token=${token}`;

const invitations = (page: Page) => page.getByRole("region", { name: /^Your invitations?$/ });

async function expectCannotBeUsed(page: Page) {
  await expect(page.getByRole("heading", { name: "This invitation cannot be used", level: 1 })).toBeVisible();
  await expect(page.getByRole("main")).toContainText("Ask the person who invited you to send a new one.");
  await expect(page.getByRole("main").getByRole("button")).toHaveCount(0);
}

test("opening an invitation, signing in and joining with no JavaScript", async ({ page }) => {
  const employer = await verifiedEmployer("nojs-invite", "No Script Joining Ltd");
  const email = newEmail("nojs-invited");
  const invitation = await invite(employer, employer.organisationId, email, "admin");
  const colleague = await createAccountAt(email, "Robin Colleague");
  const link = linkFor(invitation.token);

  await page.goto(link);
  await expect(page).toHaveURL(`/sign-in?next=${encodeURIComponent(link)}`);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();

  await expect(page).toHaveURL(link);
  await expect(page.getByRole("heading", { name: "Join No Script Joining Ltd as an admin", level: 1 })).toBeVisible();
  await expect(page.getByRole("main")).toContainText(momentInWords(invitation.expires_at));
  expect(await rolesIn(employer.organisationId)).toEqual({ [employer.id]: "admin" });

  await page.getByRole("button", { name: "Join No Script Joining Ltd" }).click();
  await expect(page).toHaveURL("/employer?notice=organisation-joined");
  await expect(statusSaying(page, "You have joined this organisation.")).toBeVisible();
  expect(await rolesIn(employer.organisationId)).toEqual({ [employer.id]: "admin", [colleague.id]: "admin" });
  expect((await invitationWithToken(invitation.token))?.accepted_at).not.toBeNull();

  // Used once, the link says so.
  await page.goto(link);
  await expectCannotBeUsed(page);
});

test("being refused with no JavaScript: the reason is on the page that comes back", async ({ page }) => {
  const employer = await verifiedEmployer("nojs-refuses", "No Script Refusing Ltd");
  const settled = await createEmployer("nojs-settled", "No Script Settled Ltd");
  const invitation = await invite(employer, employer.organisationId, settled.email);
  const link = linkFor(invitation.token);

  // Someone who already belongs to an organisation: the database's reason, and what to do.
  await signIn(page, settled.email);
  await page.goto(link);
  await expect(page.getByRole("heading", { name: "Join No Script Refusing Ltd as a member", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Join No Script Refusing Ltd" }).click();
  await expect(
    alertSaying(
      page,
      "You already belong to another organisation. You can belong to one organisation at a time. Ask an admin of your organisation to remove you first, or ask to be invited at a different email address.",
    ),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Join No Script Refusing Ltd as a member", level: 1 })).toBeVisible();
  expect(await standingOf(settled)).toEqual({ role: "employer", organisations: { [settled.organisationId]: "admin" } });
  expect(await rolesIn(employer.organisationId)).toEqual({ [employer.id]: "admin" });

  // The invitation is cancelled while its page is still open.
  await cancelInvitation(employer, invitation.id);
  await page.getByRole("button", { name: "Join No Script Refusing Ltd" }).click();
  await expect(page).toHaveURL(link);
  await expectCannotBeUsed(page);
  await expect(page.getByRole("main")).not.toContainText("No Script Refusing Ltd");
});

test("joining from get started with no JavaScript", async ({ page }) => {
  const email = newEmail("nojs-waiting");
  const person = await createAccountAt(email, "Robin Colleague");
  const first = await verifiedEmployer("nojs-first", "No Script First Ltd");
  const second = await verifiedEmployer("nojs-second", "No Script Second Ltd");
  const withdrawn = await invite(first, first.organisationId, email);
  const kept = await invite(second, second.organisationId, email);

  await signIn(page, email);
  await expect(page).toHaveURL("/get-started");
  await expect(page.getByRole("heading", { name: "Join your organisation", level: 1 })).toBeVisible();
  await expect(invitations(page).getByRole("heading")).toHaveText([
    "Join No Script Second Ltd as a member",
    "Join No Script First Ltd as a member",
  ]);

  // One is cancelled while the page is open: pressing its button explains, and joins nothing.
  await cancelInvitation(first, withdrawn.id);
  await page.getByRole("button", { name: "Join No Script First Ltd" }).click();
  await expect(page).toHaveURL(linkFor(withdrawn.token));
  await expectCannotBeUsed(page);
  expect(await standingOf(person)).toEqual({ role: null, organisations: {} });

  // The other is still there, and its own button joins its own organisation.
  await page.getByRole("link", { name: "Go to your start page" }).click();
  await expect(page).toHaveURL("/get-started");
  await expect(invitations(page).getByRole("heading")).toHaveText(["Join No Script Second Ltd as a member"]);
  await page.getByRole("button", { name: "Join No Script Second Ltd" }).click();
  await expect(page).toHaveURL("/employer?notice=organisation-joined");
  await expect(statusSaying(page, "You have joined this organisation.")).toBeVisible();
  expect(await standingOf(person)).toEqual({ role: "employer", organisations: { [second.organisationId]: "member" } });
  expect((await invitationWithToken(kept.token))?.accepted_at).not.toBeNull();
  expect(await rolesIn(first.organisationId)).toEqual({ [first.id]: "admin" });
});
