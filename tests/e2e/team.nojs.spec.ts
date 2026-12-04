import { expect, test, type Page } from "@playwright/test";
import { createAccountAt, newEmail, signIn } from "./support/people";
import { verifiedEmployer } from "./support/pipeline";
import { addColleague } from "./support/world";
import {
  acceptInvitation,
  alertSaying,
  momentInWords,
  rolesIn,
  statusSaying,
  waitingInvitationsOf,
} from "./support/trust";

// The team pages with JavaScript switched off (see playwright.config.ts): inviting,
// cancelling, changing a role, removing someone and leaving all have to work as plain web
// forms.

const TEAM = "/employer/team";

const personRow = (page: Page, email: string) =>
  page.getByRole("table", { name: "People in your organisation, in the order they joined" }).getByRole("row").filter({ hasText: email });
const invitationRow = (page: Page, email: string) =>
  page.getByRole("table", { name: "Invitations nobody has accepted yet, newest first" }).getByRole("row").filter({ hasText: email });

test("inviting, cancelling, changing a role and removing someone with no JavaScript", async ({ page, baseURL }) => {
  const employer = await verifiedEmployer("nojs-team", "No Script Team Ltd");
  const first = newEmail("nojs-cancelled");
  const second = newEmail("nojs-joins");

  await signIn(page, employer.email);
  await page.goto(TEAM);
  await expect(page.getByRole("heading", { name: "Team", level: 1 })).toBeVisible();

  // A half-filled form comes back with the problem explained and the role kept.
  await page.getByRole("radio", { name: /^Admin/ }).check();
  await page.getByRole("button", { name: "Create invitation" }).click();
  await expect(alertSaying(page, "There is a problem. Check the answers below.")).toBeVisible();
  await expect(page.getByText("Enter their email address")).toBeVisible();
  await expect(page.getByRole("radio", { name: /^Admin/ })).toBeChecked();

  // The link is shown as text to select. There is no copy button that would do nothing.
  await page.getByLabel("Email address").fill(first);
  await page.getByRole("button", { name: "Create invitation" }).click();
  await expect(page).toHaveURL(/\/employer\/team\?invited=[0-9a-f-]{36}$/);
  const [invitation] = await waitingInvitationsOf(employer.organisationId);
  expect(invitation).toMatchObject({ email: first, membership_role: "admin" });
  const fresh = page.getByRole("region", { name: "New invitation" });
  await expect(fresh).toContainText(
    `Send this link to ${first}. It works once, only for that email address, until ${momentInWords(invitation?.expires_at ?? "")}.`,
  );
  await expect(fresh.getByText(`${baseURL}/invite?token=${invitation?.token}`, { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Copy link/ })).toHaveCount(0);

  // Cancelling it, with its step to confirm.
  await invitationRow(page, first).getByRole("link", { name: `Cancel the invitation to ${first}` }).click();
  await expect(page.getByRole("heading", { name: `Cancel the invitation to ${first}?` })).toBeVisible();
  await page.getByRole("button", { name: "Cancel this invitation" }).click();
  await expect(page).toHaveURL(`${TEAM}?notice=invitation-cancelled`);
  await expect(statusSaying(page, "The invitation has been cancelled. Its link no longer works.")).toBeVisible();
  expect(await waitingInvitationsOf(employer.organisationId)).toEqual([]);

  // Someone else is invited and joins.
  await page.getByLabel("Email address").fill(second);
  await page.getByRole("button", { name: "Create invitation" }).click();
  await expect(page).toHaveURL(/\/employer\/team\?invited=[0-9a-f-]{36}$/);
  const [accepted] = await waitingInvitationsOf(employer.organisationId);
  const colleague = await createAccountAt(second, "Robin Colleague");
  await acceptInvitation(colleague, accepted?.token ?? "");
  await page.goto(TEAM);
  await expect(personRow(page, second)).toContainText("Member");

  // Their role is changed.
  await personRow(page, second).getByRole("link", { name: "Change role of Robin Colleague" }).click();
  await expect(page.getByRole("heading", { name: "Change the role of Robin Colleague" })).toBeVisible();
  await page.getByRole("radio", { name: /^Admin/ }).check();
  await page.getByRole("button", { name: "Save role" }).click();
  await expect(page).toHaveURL(`${TEAM}?notice=role-saved`);
  await expect(statusSaying(page, "Their role has been saved.")).toBeVisible();
  await expect(personRow(page, second)).toContainText("Admin");
  expect(await rolesIn(employer.organisationId)).toEqual({ [employer.id]: "admin", [colleague.id]: "admin" });

  // They are removed, with a step to confirm.
  await personRow(page, second).getByRole("link", { name: "Remove Robin Colleague" }).click();
  await expect(page.getByRole("heading", { name: "Remove Robin Colleague from No Script Team Ltd?" })).toBeVisible();
  await page.getByRole("button", { name: "Remove from organisation" }).click();
  await expect(page).toHaveURL(`${TEAM}?notice=member-removed`);
  await expect(statusSaying(page, "They have been removed from your organisation.")).toBeVisible();
  await expect(personRow(page, second)).toHaveCount(0);
  expect(await rolesIn(employer.organisationId)).toEqual({ [employer.id]: "admin" });
});

test("leaving an organisation with no JavaScript", async ({ page }) => {
  const employer = await verifiedEmployer("nojs-leave", "No Script Leavers Ltd");
  const colleague = await addColleague(employer, "nojs-leaver");

  await signIn(page, colleague.email);
  await page.goto(TEAM);
  await page.getByRole("link", { name: "Leave this organisation" }).click();
  await expect(page.getByRole("heading", { name: "Leave No Script Leavers Ltd?" })).toBeVisible();
  await page.getByRole("button", { name: "Leave organisation" }).click();
  await expect(page).toHaveURL("/get-started?notice=organisation-left");
  await expect(statusSaying(page, "You have left your organisation. Your account is still open.")).toBeVisible();
  expect(await rolesIn(employer.organisationId)).toEqual({ [employer.id]: "admin" });
});
