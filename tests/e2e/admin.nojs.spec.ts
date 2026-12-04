import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { createAccount, createEmployer, signIn } from "./support/people";
import {
  alertSaying,
  cardTitled,
  createReadyEmployer,
  documentsOf,
  inWords,
  organisationRow,
  renameOrganisation,
  rolesIn,
  statusSaying,
  todayInUk,
  uniqueName,
} from "./support/trust";
import { listingRow } from "./support/pipeline";
import {
  addColleague,
  addConcern,
  addDocument,
  concernRow,
  createPlatformAdmin,
  createVerifiedEmployer,
  daysFromToday,
  deleteAccount,
  publishListing,
  setSafeguardingLead,
} from "./support/world";

// T-Placement's own pages with JavaScript switched off (see playwright.config.ts): checking
// documents and deciding about an employer have to work as plain web forms.

test("checking an employer's documents and verifying it with no JavaScript", async ({ page }) => {
  const tpAdmin = await createPlatformAdmin();
  const name = uniqueName("No Script Works");
  const employer = await createEmployer("nojs-admin", name);
  await setSafeguardingLead(employer);
  const enteredExpiry = daysFromToday(120);
  await addDocument(employer, "insurance", { expiresOn: enteredExpiry, fileName: "certificate.pdf" });
  await addDocument(employer, "risk_assessment", { fileName: "risk-assessment.pdf" });
  const employerPage = `/admin/employers/${employer.organisationId}`;

  await signIn(page, tpAdmin.email);
  await expect(page).toHaveURL("/admin");
  await page.goto(employerPage);
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
  await expect(cardTitled(page, "Decision")).toContainText("This employer cannot be verified yet");

  // The insurance: a date that has passed is refused and kept in the box to correct.
  const documents = cardTitled(page, "Documents");
  await documents.getByRole("link", { name: "Check this document certificate.pdf" }).click();
  await expect(page.getByRole("heading", { name: "Check this document" })).toBeVisible();
  await expect(page.getByLabel("Date the insurance runs out")).toHaveValue(enteredExpiry);
  await page.getByLabel("Date the insurance runs out").fill(daysFromToday(-1));
  await page.getByRole("button", { name: "Mark as checked" }).click();
  await expect(alertSaying(page, "There is a problem. Check the answers below.")).toBeVisible();
  await expect(page.getByText("This date has passed. Insurance that has run out cannot be marked as checked.")).toBeVisible();
  await expect(page.getByLabel("Date the insurance runs out")).toHaveValue(daysFromToday(-1));
  const correctedExpiry = daysFromToday(100);
  await page.getByLabel("Date the insurance runs out").fill(correctedExpiry);
  await page.getByRole("button", { name: "Mark as checked" }).click();
  await expect(page).toHaveURL(`${employerPage}?notice=document-checked`);
  await expect(page.getByRole("status")).toContainText("The document has been marked as checked.");
  await expect(documents.getByRole("row").filter({ hasText: "certificate.pdf" })).toContainText(inWords(correctedExpiry));

  // The risk assessment.
  await documents.getByRole("link", { name: "Check this document risk-assessment.pdf" }).click();
  await expect(page.getByRole("heading", { name: "Check this document" })).toBeVisible();
  await page.getByRole("button", { name: "Mark as checked" }).click();
  await expect(page).toHaveURL(`${employerPage}?notice=document-checked`);
  expect((await documentsOf(employer.organisationId)).every((document) => document.checked_at !== null)).toBe(true);

  // Verifying needs the box ticked.
  await page.getByRole("button", { name: "Verify employer" }).click();
  await expect(page.getByText("Tick the box to confirm you have checked this employer")).toBeVisible();
  expect((await organisationRow(employer.organisationId)).status).toBe("pending");

  // The employer changes its name before the admin presses the button: refused, and the
  // page that comes back shows the name as it is now.
  const newName = uniqueName("No Script Renamed");
  await renameOrganisation(employer, newName);
  await page.getByLabel("I have checked this employer's details and read its documents").check();
  await page.getByRole("button", { name: "Verify employer" }).click();
  await expect(alertSaying(page, "These details changed after you opened this page. Check them again.")).toBeVisible();
  await expect(page.getByRole("heading", { name: newName, level: 1 })).toBeVisible();
  expect((await organisationRow(employer.organisationId)).status).toBe("pending");

  // A new name means the documents are checked again: until then the page does not offer
  // to verify.
  await expect(cardTitled(page, "Decision")).toContainText("This employer cannot be verified yet");
  await expect(page.getByLabel("I have checked this employer's details and read its documents")).toHaveCount(0);
  expect((await documentsOf(employer.organisationId)).every((document) => document.checked_at === null)).toBe(true);
  for (const file of ["certificate.pdf", "risk-assessment.pdf"]) {
    await documents.getByRole("link", { name: `Check this document ${file}` }).click();
    await expect(page.getByRole("heading", { name: "Check this document" })).toBeVisible();
    await page.getByRole("button", { name: "Mark as checked" }).click();
    await expect(page).toHaveURL(`${employerPage}?notice=document-checked`);
  }

  await page.getByLabel("I have checked this employer's details and read its documents").check();
  await page.getByRole("button", { name: "Verify employer" }).click();
  await expect(page).toHaveURL(`${employerPage}?notice=employer-verified`);
  await expect(page.getByRole("status")).toContainText("This employer is now verified and can publish listings.");
  await expect(cardTitled(page, "Where it stands")).toContainText(`Verified on ${inWords(todayInUk())}.`);
  expect((await organisationRow(employer.organisationId)).status).toBe("verified");
});

test("rejecting, then suspending after a later verification, with no JavaScript", async ({ page }) => {
  const tpAdmin = await createPlatformAdmin();
  const name = uniqueName("No Script Decisions");
  const { employer } = await createReadyEmployer("nojs-decisions", name, tpAdmin);
  const employerPage = `/admin/employers/${employer.organisationId}`;

  await signIn(page, tpAdmin.email);
  await page.goto(employerPage);
  await page.getByRole("link", { name: "Reject this employer" }).click();
  await expect(page.getByRole("heading", { name: `Reject ${name}?` })).toBeVisible();
  await expect(page.getByRole("main")).toContainText("It has no live listings at the moment.");

  // No reason: the form comes back saying what is missing.
  await page.getByRole("button", { name: "Reject employer" }).click();
  await expect(alertSaying(page, "There is a problem. Check the answers below.")).toBeVisible();
  await expect(page.getByText("Give a reason", { exact: true })).toBeVisible();
  expect((await organisationRow(employer.organisationId)).status).toBe("pending");

  await page.getByLabel("Reason").fill("The risk assessment is for a different site.\nSend the one for Bedford.");
  await page.getByRole("button", { name: "Reject employer" }).click();
  await expect(page).toHaveURL(`${employerPage}?notice=employer-rejected`);
  await expect(page.getByRole("status")).toContainText("This employer has been rejected.");
  const saved = await organisationRow(employer.organisationId);
  expect(saved.status).toBe("rejected");
  expect(saved.status_note).toBe("The risk assessment is for a different site.\nSend the one for Bedford.");

  // It can still be verified from here, and then suspended.
  await page.getByLabel("I have checked this employer's details and read its documents").check();
  await page.getByRole("button", { name: "Verify employer" }).click();
  await expect(page).toHaveURL(`${employerPage}?notice=employer-verified`);

  await page.getByRole("link", { name: "Suspend this employer" }).click();
  await expect(page.getByRole("heading", { name: `Suspend ${name}?` })).toBeVisible();
  await page.getByLabel("Reason").fill("We are looking into a concern.");
  await page.getByRole("button", { name: "Suspend employer" }).click();
  await expect(page).toHaveURL(`${employerPage}?notice=employer-suspended`);
  await expect(page.getByRole("status")).toContainText("This employer has been suspended.");
  expect((await organisationRow(employer.organisationId)).status).toBe("suspended");
});

test("picking up and closing a concern with no JavaScript", async ({ page }) => {
  const tpAdmin = await createPlatformAdmin();
  const reporter = await createAccount("nojs-concern");
  const tag = randomUUID().slice(0, 8);
  const concernId = await addConcern(reporter, `Nobody signed the visitors' book. ${tag}`);

  await signIn(page, tpAdmin.email);
  await page.goto("/admin/concerns");
  const concern = page.getByRole("main").getByRole("listitem").filter({ hasText: tag });
  await concern.getByRole("button", { name: "Start looking into it" }).click();
  await expect(page).toHaveURL(`/admin/concerns?notice=concern-investigating#concern-${concernId}`);
  await expect(statusSaying(page, "The concern is marked as being looked into by you.")).toBeVisible();
  await concern.getByRole("button", { name: "Close" }).click();
  await expect(statusSaying(page, "The concern has been closed.")).toBeVisible();
  expect((await concernRow(concernId)).status).toBe("closed");
});

test("pausing an employer's listing and making it live again with no JavaScript", async ({ page }) => {
  const tpAdmin = await createPlatformAdmin("nojs-pauser");
  const employer = await createVerifiedEmployer("nojs-paused", uniqueName("Paused Listing"), tpAdmin);
  const listingId = await publishListing(employer, { title: "Junior CAD technician" });

  await signIn(page, tpAdmin.email);
  await page.goto(`/admin/employers/${employer.organisationId}`);
  const row = cardTitled(page, "Listings").getByRole("row").filter({ hasText: "Junior CAD technician" });
  await row.getByRole("button", { name: "Pause listing" }).click();
  await expect(page).toHaveURL(`/admin/employers/${employer.organisationId}?notice=listing-paused#listings`);
  await expect(statusSaying(page, "The listing is paused. Only T-Placement can make it live again.")).toBeVisible();
  await expect(row.getByText("Paused by T-Placement", { exact: true })).toBeVisible();
  expect(await listingRow(listingId)).toMatchObject({ status: "paused" });

  await row.getByRole("button", { name: "Make live again" }).click();
  await expect(page).toHaveURL(`/admin/employers/${employer.organisationId}?notice=listing-live#listings`);
  await expect(statusSaying(page, "The listing is live again.")).toBeVisible();
  await expect(row.getByText("Live", { exact: true })).toBeVisible();
  expect(await listingRow(listingId)).toMatchObject({ status: "live" });
});

test("making one of an organisation's people its admin, when it has none, with no JavaScript", async ({ page }) => {
  const tpAdmin = await createPlatformAdmin("nojs-make-admin");
  const employer = await createVerifiedEmployer("nojs-no-admin", uniqueName("No Admin"), tpAdmin);
  const member = await addColleague(employer, "nojs-no-admin-member");
  await deleteAccount(employer);

  await signIn(page, tpAdmin.email);
  await page.goto(`/admin/employers/${employer.organisationId}`);
  const people = cardTitled(page, "People");
  await expect(people).toContainText("This organisation has no admin");
  await people.getByRole("row").filter({ hasText: member.email }).getByRole("button", { name: "Make admin" }).click();
  await expect(page).toHaveURL(`/admin/employers/${employer.organisationId}?notice=member-made-admin#people`);
  await expect(statusSaying(page, "That person is now an admin of this organisation")).toBeVisible();
  await expect(people).not.toContainText("This organisation has no admin");
  await expect(people.getByRole("button", { name: "Make admin" })).toHaveCount(0);
  expect(await rolesIn(employer.organisationId)).toEqual({ [member.id]: "admin" });
});
