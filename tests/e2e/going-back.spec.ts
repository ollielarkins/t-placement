import { expect, test, type Page } from "@playwright/test";
import { createEmployer, newEmail, signIn } from "./support/people";
import { cardCalled, sharedAdmin, verifiedEmployer } from "./support/pipeline";
import { cardTitled, checkStep, inWords, todayInUk, uniqueName } from "./support/trust";
import { addDocument, setSafeguardingLead } from "./support/world";

// The browser's back button. A browser keeps the pages it has shown and brings them back as
// they were. Every action that changes something throws those pages away first, so going
// back shows things as they now are. These stories cover the team, an organisation's checks
// and T-Placement's own pages. Listings, applications, placements and hours have theirs
// beside their other tests (dashboard.spec.ts, placements-hours.spec.ts).

const CHECKS = "/employer/organisation/verification";

const firstSteps = (page: Page) => cardCalled(page, "First steps").getByRole("listitem");
const waitingInvitations = (page: Page) =>
  page.getByRole("table", { name: "Invitations nobody has accepted yet, newest first" });

test("going back after inviting someone shows the invitation, and the dashboard's step as done so far", async ({ page }) => {
  const employer = await verifiedEmployer("back-team", "Back Button Ltd");
  const email = newEmail("back-invited");
  await signIn(page, employer.email);
  await expect(page).toHaveURL("/employer");
  const colleague = firstSteps(page).nth(2);
  await expect(colleague.getByRole("heading")).toHaveText(/^Invite a colleague\s*To do$/);

  await colleague.getByRole("link", { name: "Invite a colleague" }).click();
  await expect(page).toHaveURL("/employer/team");
  await expect(page.getByText("No invitations are waiting to be accepted.")).toBeVisible();
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Create invitation" }).click();
  await expect(page).toHaveURL(/\/employer\/team\?invited=[0-9a-f-]{36}$/);

  // Back to the team page as it was opened: the invitation is on it now.
  await page.goBack();
  await expect(page).toHaveURL("/employer/team");
  await expect(waitingInvitations(page).getByRole("row").filter({ hasText: email })).toBeVisible();
  await expect(page.getByText("No invitations are waiting to be accepted.")).toHaveCount(0);

  // Back to the dashboard: the step knows someone has been invited.
  await page.goBack();
  await expect(page).toHaveURL("/employer");
  await expect(colleague.getByRole("heading")).toHaveText(/^Invite a colleague\s*Invited$/);
  await expect(colleague).toContainText("You have invited someone. They have not joined yet.");
});

test("going back after giving the last thing we need shows the checks and the dashboard as waiting for us", async ({ page }) => {
  // Both documents are uploaded already. Only the safeguarding lead is missing.
  const employer = await createEmployer("back-checks", "Nearly There Ltd");
  await addDocument(employer, "insurance");
  await addDocument(employer, "risk_assessment");

  await signIn(page, employer.email);
  await expect(page).toHaveURL("/employer");
  const checks = firstSteps(page).nth(0);
  await expect(checks.getByRole("heading")).toHaveText(/^Finish your organisation's checks\s*Waiting to be verified$/);
  await expect(checks).toContainText("We check every employer before students can see their listings.");

  await checks.getByRole("link", { name: "See what we need from you" }).click();
  await expect(page).toHaveURL(CHECKS);
  const standing = cardTitled(page, "Where things stand");
  await expect(standing).toContainText("We cannot verify your organisation yet.");
  await expect(checkStep(page, "A safeguarding lead").getByText("To do", { exact: true })).toBeVisible();

  await page.getByRole("link", { name: "Add a safeguarding lead" }).click();
  await page.getByLabel("Full name").fill("Jo Safeguard");
  await page.getByLabel("Email address").fill("jo.safeguard@example.test");
  await page.getByRole("button", { name: "Save safeguarding lead" }).click();
  await expect(page).toHaveURL(`${CHECKS}?notice=safeguarding-lead-saved`);

  // Back past the form to the checks page as it was opened: nothing is left to do.
  await page.goBack();
  await expect(page).toHaveURL(`${CHECKS}/safeguarding-lead`);
  await page.goBack();
  await expect(page).toHaveURL(CHECKS);
  await expect(checkStep(page, "A safeguarding lead").getByText("Done", { exact: true })).toBeVisible();
  await expect(standing).toContainText("You have given us everything we need.");
  await expect(standing).not.toContainText("We cannot verify your organisation yet.");

  // Back to the dashboard: it says the same, and no longer asks for anything.
  await page.goBack();
  await expect(page).toHaveURL("/employer");
  await expect(checks.getByRole("heading")).toHaveText(/^Finish your organisation's checks\s*Waiting to be verified$/);
  await expect(checks).toContainText(
    "You have given us everything we need. There is nothing more for you to do: we will check it and send you a notification.",
  );
  await expect(checks.getByRole("link")).toHaveText("See your checks and documents");
  await expect(checks.getByRole("link")).toHaveAttribute("href", CHECKS);
  await expect(page.getByRole("link", { name: "See what we need from you" })).toHaveCount(0);
});

test("going back after checking a document shows T-Placement's admin the document as checked", async ({ page }) => {
  const name = uniqueName("Back Checked");
  const employer = await createEmployer("back-admin", name);
  await setSafeguardingLead(employer);
  await addDocument(employer, "risk_assessment", { fileName: "site-risks.pdf" });
  const admin = await sharedAdmin();

  await signIn(page, admin.email);
  await page.goto(`/admin/employers/${employer.organisationId}`);
  const documents = cardTitled(page, "Documents");
  const row = documents.getByRole("row").filter({ hasText: "site-risks.pdf" });
  await expect(row).toContainText("Waiting to be checked");
  await row.getByRole("link", { name: "Check this document site-risks.pdf" }).click();
  await expect(page.getByRole("heading", { name: "Check this document" })).toBeVisible();
  await page.getByRole("button", { name: "Mark as checked" }).click();
  await expect(page).toHaveURL(`/admin/employers/${employer.organisationId}?notice=document-checked`);

  // Back to the page with the button: it no longer offers to check the document again.
  await page.goBack();
  await expect(page.getByRole("heading", { name: "This document has already been checked" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Mark as checked" })).toHaveCount(0);

  // Back to the employer's page as it was opened: the document is checked there too.
  await page.goBack();
  await expect(page).toHaveURL(`/admin/employers/${employer.organisationId}`);
  await expect(row).toContainText(`Checked on ${inWords(todayInUk())}`);
  await expect(row.getByRole("link", { name: /^Check this document/ })).toHaveCount(0);
});
