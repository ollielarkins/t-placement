import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { createAccount, createEmployer, signIn } from "./support/people";
import {
  alertSaying,
  cardTitled,
  checkDocument,
  checkStep,
  countRows,
  createReadyEmployer,
  documentsOf,
  expectNoAccess,
  expectPageNotFound,
  findInWaitingQueue,
  inWords,
  listingStatus,
  notificationsFor,
  organisationRow,
  pdfFile,
  pngFile,
  removePlatformAdmin,
  renameOrganisation,
  setInsuranceExpiry,
  signedInAs,
  statusSaying,
  todayInUk,
  uniqueName,
} from "./support/trust";
import {
  addConcern,
  addDocument,
  addManyConcerns,
  concernRow,
  createCollege,
  createPlatformAdmin,
  createStudent,
  createVerifiedEmployer,
  daysFromToday,
  placeStudent,
  publishListing,
  reportConcern,
  setConcernStatus,
  setSafeguardingLead,
} from "./support/world";

// T-Placement's own pages: the queue of employers, the page where one is checked and
// decided, and the list of concerns. Only T-Placement's admins may open or use any of it.

const CHECKS = "/employer/organisation/verification";

test("the whole loop: an employer gives what is needed, an admin checks it and verifies, the employer sees Verified", async ({
  page,
  browser,
}) => {
  const name = uniqueName("Loop Engineering");
  const employer = await createEmployer("loop", name);
  const tpAdmin = await createPlatformAdmin();

  // The employer names a safeguarding lead and uploads both documents.
  await signIn(page, employer.email);
  await page.goto(`${CHECKS}/safeguarding-lead`);
  await page.getByLabel("Full name").fill("Jo Safeguard");
  await page.getByLabel("Email address").fill("jo.safeguard@example.test");
  await page.getByRole("button", { name: "Save safeguarding lead" }).click();
  await expect(page).toHaveURL(`${CHECKS}?notice=safeguarding-lead-saved`);

  const enteredExpiry = daysFromToday(200);
  await page.goto(`${CHECKS}/insurance`);
  await page.getByLabel("Certificate").setInputFiles(pdfFile("liability-insurance.pdf"));
  await page.getByLabel("Date the insurance runs out").fill(enteredExpiry);
  await page.getByRole("button", { name: "Upload certificate" }).click();
  await expect(page).toHaveURL(`${CHECKS}?notice=insurance-uploaded`);

  await page.goto(`${CHECKS}/risk-assessment`);
  await page.getByLabel("Risk assessment").setInputFiles(pngFile("risk-assessment.png"));
  await page.getByRole("button", { name: "Upload risk assessment" }).click();
  await expect(page).toHaveURL(`${CHECKS}?notice=risk-assessment-uploaded`);
  await expect(cardTitled(page, "Where things stand")).toContainText("You have given us everything we need.");

  // The admin finds the employer in the queue, with what it has given so far.
  const adminPage = await signedInAs(browser, tpAdmin);
  await expect(adminPage).toHaveURL("/admin");
  const row = await findInWaitingQueue(adminPage, name);
  await expect(row).toContainText(inWords(todayInUk()));
  await expect(row.getByText("Given", { exact: true })).toBeVisible();
  await expect(row.getByText("To check", { exact: true })).toHaveCount(2);

  // Everything needed to decide is on the employer's page.
  await row.getByRole("link", { name }).click();
  await expect(adminPage.getByRole("heading", { name, level: 1 })).toBeVisible();
  await expect(cardTitled(adminPage, "Where it stands").getByText("Waiting to be verified", { exact: true })).toBeVisible();
  const details = cardTitled(adminPage, "Organisation details");
  await expect(details).toContainText(name);
  await expect(details).toContainText("1 Test Street, Bedford, MK40 1AB");
  await expect(details).toContainText("East of England");
  const lead = cardTitled(adminPage, "Safeguarding lead");
  await expect(lead).toContainText("Jo Safeguard");
  await expect(lead).toContainText("jo.safeguard@example.test");
  const people = adminPage.getByRole("table", { name: "People in this organisation" });
  await expect(people.getByRole("row").filter({ hasText: employer.email })).toContainText("Sam Tester");
  await expect(people.getByRole("row").filter({ hasText: employer.email })).toContainText("Admin");

  // It cannot be verified until its documents have been checked.
  const decision = cardTitled(adminPage, "Decision");
  await expect(decision).toContainText("This employer cannot be verified yet");
  await expect(decision).toContainText("its insurance to be checked");
  await expect(decision).toContainText("its risk assessment to be checked");
  await expect(adminPage.getByRole("button", { name: "Verify employer" })).toHaveCount(0);

  // The admin can download each file.
  const [insuranceDocument, riskDocument] = await documentsOf(employer.organisationId);
  const downloaded = await adminPage.context().request.get(`/files/${insuranceDocument?.id}`);
  expect(downloaded.status()).toBe(200);
  expect(downloaded.headers()["content-disposition"]).toContain("attachment");

  // Checking the insurance: the date the employer entered is offered, and corrected here.
  const documents = cardTitled(adminPage, "Documents");
  await documents.getByRole("link", { name: "Check this document liability-insurance.pdf" }).click();
  await expect(adminPage.getByRole("heading", { name: "Check this document" })).toBeVisible();
  await expect(adminPage.getByRole("main")).toContainText(`Employer's liability insurance from ${name}`);
  await expect(adminPage.getByLabel("Date the insurance runs out")).toHaveValue(enteredExpiry);
  const correctedExpiry = daysFromToday(180);
  await adminPage.getByLabel("Date the insurance runs out").fill(correctedExpiry);
  await adminPage.getByRole("button", { name: "Mark as checked" }).click();
  await expect(adminPage).toHaveURL(`/admin/employers/${employer.organisationId}?notice=document-checked`);
  await expect(adminPage.getByRole("status")).toContainText("The document has been marked as checked.");
  const insuranceRow = documents.getByRole("row").filter({ hasText: "liability-insurance.pdf" });
  await expect(insuranceRow).toContainText(`Checked on ${inWords(todayInUk())}`);
  await expect(insuranceRow).toContainText(inWords(correctedExpiry));
  await expect(insuranceRow.getByRole("link", { name: /^Check this document/ })).toHaveCount(0);

  // Checking the risk assessment.
  await documents.getByRole("link", { name: "Check this document risk-assessment.png" }).click();
  await expect(adminPage.getByRole("heading", { name: "Check this document" })).toBeVisible();
  await expect(adminPage.getByLabel("Date the insurance runs out")).toHaveCount(0);
  await adminPage.getByRole("button", { name: "Mark as checked" }).click();
  await expect(adminPage).toHaveURL(`/admin/employers/${employer.organisationId}?notice=document-checked`);

  // Now it can be verified, once the admin has said they checked it.
  await expect(decision).toContainText("Verifying lets this employer publish listings that students can see.");
  await adminPage.getByRole("button", { name: "Verify employer" }).click();
  await expect(adminPage.getByText("Tick the box to confirm you have checked this employer")).toBeVisible();
  expect((await organisationRow(employer.organisationId)).status).toBe("pending");
  await adminPage.getByLabel("I have checked this employer's details and read its documents").check();
  await adminPage.getByRole("button", { name: "Verify employer" }).click();
  await expect(adminPage).toHaveURL(`/admin/employers/${employer.organisationId}?notice=employer-verified`);
  await expect(adminPage.getByRole("status")).toContainText("This employer is now verified and can publish listings.");
  const standing = cardTitled(adminPage, "Where it stands");
  await expect(standing.getByText("Verified", { exact: true })).toBeVisible();
  await expect(standing).toContainText(`Verified on ${inWords(todayInUk())}.`);
  await expect(adminPage.getByRole("button", { name: "Verify employer" })).toHaveCount(0);
  await expect(adminPage.getByRole("link", { name: "Suspend this employer" })).toBeVisible();

  // It has moved to the Verified tab, newest first.
  await adminPage.getByRole("link", { name: "Back to employer checks" }).click();
  await expect(adminPage).toHaveURL("/admin?status=verified");
  await expect(adminPage.getByRole("link", { name, exact: true })).toBeVisible();

  // The employer sees it, and has been told.
  await page.goto(CHECKS);
  const employerStanding = cardTitled(page, "Where things stand");
  await expect(employerStanding.getByText("Verified", { exact: true })).toBeVisible();
  await expect(employerStanding).toContainText(`We verified your organisation on ${inWords(todayInUk())}. You can publish listings.`);
  await expect(checkStep(page, "Employer's liability insurance").getByText("Done", { exact: true })).toBeVisible();
  await expect(checkStep(page, "A risk assessment").getByText("Done", { exact: true })).toBeVisible();
  await expect(page.getByText("Your organisation is waiting to be verified.")).toHaveCount(0);
  expect(await notificationsFor(employer, "organisation_verified")).toEqual([{ organisation_id: employer.organisationId }]);
  expect(await notificationsFor(employer, "document_checked")).toEqual(
    expect.arrayContaining([
      { document_id: insuranceDocument?.id, kind: "insurance" },
      { document_id: riskDocument?.id, kind: "risk_assessment" },
    ]),
  );
  expect((await documentsOf(employer.organisationId)).map((document) => document.expires_on)).toEqual([correctedExpiry, null]);
  await adminPage.context().close();
});

test("verifying is refused when the employer changed its details after the admin opened the page", async ({ page }) => {
  const tpAdmin = await createPlatformAdmin();
  const name = uniqueName("Before Rename");
  const { employer, insurance, riskAssessment } = await createReadyEmployer("renamed", name, tpAdmin);

  await signIn(page, tpAdmin.email);
  await page.goto(`/admin/employers/${employer.organisationId}`);
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
  const confirm = page.getByLabel("I have checked this employer's details and read its documents");
  const verify = page.getByRole("button", { name: "Verify employer" });

  // The employer changes its name while the admin is reading.
  const newName = uniqueName("After Rename");
  await renameOrganisation(employer, newName);
  await confirm.check();
  await verify.click();
  await expect(alertSaying(page, "These details changed after you opened this page. Check them again.")).toBeVisible();
  expect((await organisationRow(employer.organisationId)).status).toBe("pending");
  // The page now shows the details as they are. A new name means the documents have to be
  // checked again, so until they are the page does not offer to verify.
  await expect(page.getByRole("heading", { name: newName, level: 1 })).toBeVisible();
  await expect(cardTitled(page, "Organisation details")).toContainText(newName);
  await expect(cardTitled(page, "Decision")).toContainText("This employer cannot be verified yet");
  await expect(verify).toHaveCount(0);
  expect((await documentsOf(employer.organisationId)).every((document) => document.checked_at === null)).toBe(true);
  await checkDocument(tpAdmin, insurance);
  await checkDocument(tpAdmin, riskAssessment);
  await page.reload();
  await expect(confirm).not.toBeChecked();

  // The same for the safeguarding lead.
  await setSafeguardingLead(employer, "Jo Safeguard", "someone.else@example.test");
  await confirm.check();
  await verify.click();
  await expect(alertSaying(page, "These details changed after you opened this page. Check them again.")).toBeVisible();
  await expect(cardTitled(page, "Safeguarding lead")).toContainText("someone.else@example.test");
  expect((await organisationRow(employer.organisationId)).status).toBe("pending");

  // Having read what is there now, the admin can verify.
  await expect(confirm).not.toBeChecked();
  await confirm.check();
  await verify.click();
  await expect(page).toHaveURL(`/admin/employers/${employer.organisationId}?notice=employer-verified`);
  const saved = await organisationRow(employer.organisationId);
  expect(saved.status).toBe("verified");
  expect(saved.name).toBe(newName);
});

test("when the database refuses to verify, its reason is shown", async ({ page }) => {
  const tpAdmin = await createPlatformAdmin();
  const { employer, insurance } = await createReadyEmployer("db-refuses", uniqueName("Lapsed Cover"), tpAdmin);

  await signIn(page, tpAdmin.email);
  await page.goto(`/admin/employers/${employer.organisationId}`);
  await page.getByLabel("I have checked this employer's details and read its documents").check();

  // The insurance runs out before the admin presses the button.
  await setInsuranceExpiry(insurance, daysFromToday(-1));
  await page.getByRole("button", { name: "Verify employer" }).click();
  await expect(
    alertSaying(page, "This employer cannot be verified yet. It still needs: a checked insurance document that has not expired."),
  ).toBeVisible();
  expect((await organisationRow(employer.organisationId)).status).toBe("pending");

  // The page under the message has been read afresh: it says the same in its own words
  // and no longer offers to verify.
  const decision = cardTitled(page, "Decision");
  await expect(decision).toContainText("This employer cannot be verified yet");
  await expect(decision).toContainText("insurance that has not run out");
  await expect(cardTitled(page, "Where it stands").getByText("Expired", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Verify employer" })).toHaveCount(0);
});

test("rejecting needs a reason, which the employer then reads", async ({ page, browser }) => {
  const tpAdmin = await createPlatformAdmin();
  const name = uniqueName("Rejected Works");
  const employer = await createEmployer("to-reject", name);
  await addDocument(employer, "insurance");

  await signIn(page, tpAdmin.email);
  await page.goto(`/admin/employers/${employer.organisationId}`);
  await page.getByRole("link", { name: "Reject this employer" }).click();
  await expect(page.getByRole("heading", { name: `Reject ${name}?` })).toBeVisible();
  // Said before the admin confirms.
  await expect(page.getByText("Rejecting pauses this employer's live listings")).toBeVisible();
  await expect(page.getByRole("main")).toContainText("It has no live listings at the moment.");

  await page.getByRole("button", { name: "Reject employer" }).click();
  await expect(page.getByText("Give a reason", { exact: true })).toBeVisible();
  expect((await organisationRow(employer.organisationId)).status).toBe("pending");

  const reason = "The insurance certificate is in the name of a different company.";
  await page.getByLabel("Reason").fill(reason);
  await page.getByRole("button", { name: "Reject employer" }).click();
  await expect(page).toHaveURL(`/admin/employers/${employer.organisationId}?notice=employer-rejected`);
  await expect(page.getByRole("status")).toContainText("This employer has been rejected.");
  const standing = cardTitled(page, "Where it stands");
  await expect(standing.getByText("Not verified", { exact: true })).toBeVisible();
  await expect(standing).toContainText(`Reason given to the employer: ${reason}`);
  await expect(page.getByRole("link", { name: "Reject this employer" })).toHaveCount(0);

  // It is on the Not verified tab, and rejecting it a second time is not offered.
  await page.goto("/admin?status=rejected");
  await expect(page.getByRole("link", { name, exact: true })).toBeVisible();
  await page.goto(`/admin/employers/${employer.organisationId}/reject`);
  await expect(page.getByRole("heading", { name: "This employer cannot be rejected now" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Reject employer" })).toHaveCount(0);

  // The employer reads the reason.
  const employerPage = await signedInAs(browser, employer);
  await employerPage.goto(CHECKS);
  await expect(cardTitled(employerPage, "Where things stand")).toContainText(`Reason: ${reason}`);
  expect(await notificationsFor(employer, "organisation_rejected")).toEqual([{ organisation_id: employer.organisationId }]);

  // When the employer asks to be checked again it is back in the Waiting tab, with the old reason.
  await employerPage.getByRole("button", { name: "Ask us to check again" }).click();
  await expect(employerPage).toHaveURL(`${CHECKS}?notice=sent-for-checking`);
  await employerPage.context().close();
  await page.goto(`/admin/employers/${employer.organisationId}`);
  await expect(standing.getByText("Waiting to be verified", { exact: true })).toBeVisible();
  await expect(standing).toContainText(`It was rejected before and has asked to be checked again. The reason given last time: ${reason}`);
  await expect(page.getByRole("link", { name: "Reject this employer" })).toBeVisible();
});

test("suspending a verified employer pauses its live listings, and the suspension can be lifted", async ({ page, browser }) => {
  const tpAdmin = await createPlatformAdmin();
  const name = uniqueName("Suspended Systems");
  const employer = await createVerifiedEmployer("to-suspend", name, tpAdmin);
  const listingId = await publishListing(employer);
  expect(await listingStatus(listingId)).toBe("live");

  await signIn(page, tpAdmin.email);
  await page.goto(`/admin/employers/${employer.organisationId}`);
  await expect(page.getByRole("button", { name: "Verify employer" })).toHaveCount(0);
  await page.getByRole("link", { name: "Suspend this employer" }).click();
  await expect(page.getByRole("heading", { name: `Suspend ${name}?` })).toBeVisible();
  await expect(page.getByText("Suspending pauses this employer's live listings")).toBeVisible();
  await expect(page.getByRole("main")).toContainText("Its 1 live listing will be paused, so students will no longer see it.");

  await page.getByRole("button", { name: "Suspend employer" }).click();
  await expect(page.getByText("Give a reason", { exact: true })).toBeVisible();
  expect(await listingStatus(listingId)).toBe("live");

  const reason = "A college has raised a concern that we are looking into.";
  await page.getByLabel("Reason").fill(reason);
  await page.getByRole("button", { name: "Suspend employer" }).click();
  await expect(page).toHaveURL(`/admin/employers/${employer.organisationId}?notice=employer-suspended`);
  await expect(page.getByRole("status")).toContainText("This employer has been suspended.");
  const standing = cardTitled(page, "Where it stands");
  await expect(standing.getByText("Suspended", { exact: true })).toBeVisible();
  await expect(standing).toContainText(`Reason given to the employer: ${reason}`);
  expect(await listingStatus(listingId)).toBe("paused");
  await page.goto("/admin?status=suspended");
  await expect(page.getByRole("link", { name, exact: true })).toBeVisible();

  // The employer is told, with the reason.
  const employerPage = await signedInAs(browser, employer);
  await employerPage.goto(CHECKS);
  await expect(cardTitled(employerPage, "Where things stand")).toContainText("Your organisation is suspended.");
  await expect(cardTitled(employerPage, "Where things stand")).toContainText(`Reason: ${reason}`);
  await employerPage.context().close();

  // Lifting the suspension verifies it again. Its listing stays paused until it says otherwise.
  await page.goto(`/admin/employers/${employer.organisationId}`);
  await expect(page.getByRole("link", { name: "Suspend this employer" })).toHaveCount(0);
  await expect(cardTitled(page, "Decision")).toContainText("Lifting the suspension verifies this employer again.");
  await page.getByLabel("I have checked this employer's details and read its documents").check();
  await page.getByRole("button", { name: "Lift the suspension" }).click();
  await expect(page).toHaveURL(`/admin/employers/${employer.organisationId}?notice=employer-verified`);
  await expect(standing.getByText("Verified", { exact: true })).toBeVisible();
  expect((await organisationRow(employer.organisationId)).status).toBe("verified");
  expect(await listingStatus(listingId)).toBe("paused");
});

test("the queue has a tab for each status with its count, and long lists are paged", async ({ page }) => {
  const tpAdmin = await createPlatformAdmin();
  // More than 25 employers must be waiting for there to be a second page, with a few to
  // spare because other tests are verifying and rejecting employers at the same time.
  const missing = 30 - (await countRows("organisations", { type: "employer", status: "pending" }));
  for (let made = 0; made < missing; made += 6) {
    await Promise.all(Array.from({ length: Math.min(6, missing - made) }, () => createEmployer("queue-filler", uniqueName("Queue Filler"))));
  }

  await signIn(page, tpAdmin.email);
  await expect(page).toHaveURL("/admin");
  await expect(page.getByRole("heading", { name: "Employer checks" })).toBeVisible();
  const tabs = page.getByRole("navigation", { name: "Employers by status" });
  await expect(tabs.getByRole("link")).toHaveText([/^Waiting \(\d+\)$/, /^Verified \(\d+\)$/, /^Not verified \(\d+\)$/, /^Suspended \(\d+\)$/]);
  await expect(tabs.getByRole("link", { name: /^Waiting/ })).toHaveAttribute("aria-current", "page");

  // The first page: 25 employers, the ones that have waited longest.
  const table = page.getByRole("table", { name: "Employers waiting to be checked, the one that has waited longest first" });
  await expect(table.getByRole("row")).toHaveCount(26);
  const pager = page.getByRole("navigation", { name: "Pages" });
  await expect(pager).toContainText(/Showing 1 to 25 of \d+ employers/);
  await expect(pager.getByRole("link", { name: "Previous page" })).toHaveCount(0);
  await pager.getByRole("link", { name: "Next page" }).click();
  await expect(page).toHaveURL("/admin?page=2");
  await expect(pager).toContainText(/Showing 26 to \d+ of \d+ employers/);
  await pager.getByRole("link", { name: "Previous page" }).click();
  await expect(page).toHaveURL("/admin");

  // The tab is in the address.
  await tabs.getByRole("link", { name: /^Verified/ }).click();
  await expect(page).toHaveURL("/admin?status=verified");
  await expect(tabs.getByRole("link", { name: /^Verified/ })).toHaveAttribute("aria-current", "page");
  await expect(tabs.getByRole("link", { name: /^Waiting/ })).not.toHaveAttribute("aria-current", "page");

  // A page number past the end, or a status that is not one, falls back to something real.
  await page.goto("/admin?status=verified&page=99999");
  await expect(page).toHaveURL("/admin?status=verified");
  await page.goto("/admin?status=deleted&page=minus-one");
  await expect(tabs.getByRole("link", { name: /^Waiting/ })).toHaveAttribute("aria-current", "page");
  await expect(pager).toContainText(/Showing 1 to 25 of \d+ employers/);
});

test("waiting employers are listed oldest first", async ({ page }) => {
  const tpAdmin = await createPlatformAdmin();
  const [firstName, secondName] = [uniqueName("Signed Up First"), uniqueName("Signed Up Second")];
  await createEmployer("oldest-first-a", firstName);
  await createEmployer("oldest-first-b", secondName);

  await signIn(page, tpAdmin.email);
  const namesOnThisPage = () => page.getByRole("table").getByRole("link").allInnerTexts();
  const pageNumber = () => Number(new URL(page.url()).searchParams.get("page") ?? 1);

  // Other tests add, verify and reject employers while this one runs, and each of those
  // moves every row after it. So the two are compared as they stand in one load of one
  // page. When a page boundary falls between them, the older one must be on an earlier
  // page; if the rows moved between those two looks, it looks again. A list in the wrong
  // order fails every time, however often it is looked at.
  await expect(async () => {
    await findInWaitingQueue(page, secondName);
    const names = await namesOnThisPage();
    expect(names).toContain(secondName);
    if (names.includes(firstName)) {
      expect(names.indexOf(firstName)).toBeLessThan(names.indexOf(secondName));
      return;
    }
    const pageOfSecond = pageNumber();
    await findInWaitingQueue(page, firstName);
    expect(pageNumber()).toBeLessThan(pageOfSecond);
  }).toPass({ timeout: 30_000 });
});

test("an admin reads the concerns people have raised, newest first", async ({ page }) => {
  const tpAdmin = await createPlatformAdmin();
  const name = uniqueName("Concern Engineering");
  const employer = await createVerifiedEmployer("concern-employer", name, tpAdmin);
  const college = await createCollege("concern-college");
  const student = await createStudent(college, "Alex Student");
  const { placementId, listingId } = await placeStudent({ employer, college, student });

  const tag = randomUUID().slice(0, 8);
  const aboutPlacement = `My supervisor asked me to work alone on a live panel. ${tag}\n<b>Second line</b>`;
  const aboutListing = `The hours on this listing are wrong. ${tag}`;
  await reportConcern(student, { placementId, category: "safeguarding", body: aboutPlacement });
  await reportConcern(college.staff, { listingId, category: "listing", body: aboutListing });

  await signIn(page, tpAdmin.email);
  await page.getByRole("link", { name: "Concerns" }).click();
  await expect(page.getByRole("heading", { name: "Concerns", level: 1 })).toBeVisible();
  await expect(page).toHaveURL("/admin/concerns");

  const concerns = page.getByRole("main").getByRole("listitem");
  const first = concerns.filter({ hasText: `live panel. ${tag}` });
  await expect(first.getByRole("heading", { name: "Safeguarding: someone may be at risk of harm" })).toBeVisible();
  await expect(first.getByText("Open", { exact: true })).toBeVisible();
  await expect(first).toContainText(`Raised on ${inWords(todayInUk())} at`);
  await expect(first).toContainText("by Alex Student (Student)");
  await expect(first).toContainText("Electrical engineering placement");
  await expect(first.getByRole("link", { name })).toHaveAttribute("href", `/admin/employers/${employer.organisationId}`);
  // What was written is shown as written: tags are text, not part of the page.
  await expect(first).toContainText("<b>Second line</b>");
  await expect(first.locator("b")).toHaveCount(0);
  // Names only: no contact details.
  await expect(first).not.toContainText(student.email);

  const second = concerns.filter({ hasText: aboutListing });
  await expect(second.getByRole("heading", { name: "A problem with a listing" })).toBeVisible();
  await expect(second).toContainText("by Chris College (College staff)");
  await expect(second).toContainText("Electrical engineering placement");
  await expect(second.getByRole("link", { name })).toBeVisible();

  // The one raised last comes first.
  const texts = await concerns.allInnerTexts();
  const position = (text: string) => texts.findIndex((entry) => entry.includes(text));
  expect(position(aboutListing)).toBeGreaterThanOrEqual(0);
  expect(position(aboutListing)).toBeLessThan(position(`live panel. ${tag}`));

  // An open concern can be picked up, or closed.
  await expect(first.getByRole("button")).toHaveText([/^Start looking into it/, /^Close/]);
});

test("an admin picks up a concern, closes it and can open it again", async ({ page }) => {
  const tpAdmin = await createPlatformAdmin();
  const reporter = await createAccount("concern-mover");
  const tag = randomUUID().slice(0, 8);
  const concernId = await addConcern(reporter, `Someone left the workshop gate open. ${tag}`);
  const today = inWords(todayInUk());

  await signIn(page, tpAdmin.email);
  await page.goto("/admin/concerns");
  const concern = page.getByRole("main").getByRole("listitem").filter({ hasText: tag });
  await expect(concern.getByText("Open", { exact: true })).toBeVisible();

  await concern.getByRole("button", { name: "Start looking into it" }).click();
  await expect(page).toHaveURL(`/admin/concerns?notice=concern-investigating#concern-${concernId}`);
  await expect(statusSaying(page, "The concern is marked as being looked into by you.")).toBeVisible();
  await expect(concern.getByText("Being looked into", { exact: true })).toBeVisible();
  await expect(concern).toContainText(`Being looked into by Pat Admin since ${today} at`);
  await expect(concern.getByRole("button")).toHaveText([/^Close/, /^Stop looking into it/]);
  expect(await concernRow(concernId)).toMatchObject({ status: "investigating", handled_by: tpAdmin.id });

  await concern.getByRole("button", { name: "Close" }).click();
  await expect(page).toHaveURL(`/admin/concerns?notice=concern-closed#concern-${concernId}`);
  await expect(statusSaying(page, "The concern has been closed.")).toBeVisible();
  await expect(concern.getByText("Closed", { exact: true })).toBeVisible();
  await expect(concern).toContainText(`Closed by Pat Admin on ${today} at`);
  await expect(concern.getByRole("button")).toHaveText([/^Reopen/]);

  await concern.getByRole("button", { name: "Reopen" }).click();
  await expect(statusSaying(page, "The concern is open again.")).toBeVisible();
  await expect(concern.getByText("Open", { exact: true })).toBeVisible();
  await expect(concern).not.toContainText("Closed by");
  expect(await concernRow(concernId)).toEqual({ status: "open", handled_by: null, handled_at: null });

  // A button pressed on a page that has gone out of date asks for what is already so, which
  // changes nothing and is not an error.
  await setConcernStatus(tpAdmin, concernId, "investigating");
  await concern.getByRole("button", { name: "Start looking into it" }).click();
  await expect(statusSaying(page, "The concern is marked as being looked into by you.")).toBeVisible();
  expect((await concernRow(concernId)).status).toBe("investigating");
});

test("a concern about one of T-Placement's admins is kept from that admin, in the list and in the count", async ({
  page,
  browser,
}) => {
  const subject = await createPlatformAdmin("tp-admin-subject");
  const colleague = await createPlatformAdmin("tp-admin-colleague");
  const reporter = await createAccount("concern-about-admin");
  const tag = randomUUID().slice(0, 8);
  await addConcern(reporter, `The admin who checked our documents was rude on the phone. ${tag}`, subject);

  // Another admin reads it, with the name of the admin it is about, and can act on it.
  await signIn(page, colleague.email);
  await page.goto("/admin/concerns");
  const concern = page.getByRole("main").getByRole("listitem").filter({ hasText: tag });
  await expect(concern.getByText("Person named")).toBeVisible();
  await expect(concern).toContainText("Pat Admin");
  await expect(concern.getByRole("button")).toHaveText([/^Start looking into it/, /^Close/]);

  // The admin it is about does not see it at all.
  const subjectPage = await signedInAs(browser, subject);
  await subjectPage.goto("/admin/concerns");
  await expect(subjectPage.getByRole("heading", { name: "Concerns", level: 1 })).toBeVisible();
  await expect(subjectPage.getByRole("main").getByRole("listitem").filter({ hasText: tag })).toHaveCount(0);

  // Nor is it in their count. Other tests raise concerns while this one runs, so both pages
  // are read again until they were read between two of those.
  const totalOn = async (on: Page) => {
    const text = (await on.getByRole("navigation", { name: "Pages" }).textContent()) ?? "";
    const total = /of ([\d,]+) concerns?/.exec(text)?.[1];
    if (!total) throw new Error(`No count in "${text}"`);
    return Number(total.replaceAll(",", ""));
  };
  await expect(async () => {
    await Promise.all([page.reload(), subjectPage.reload()]);
    const [seen, seenBySubject] = await Promise.all([totalOn(page), totalOn(subjectPage)]);
    expect(seenBySubject).toBe(seen - 1);
  }).toPass({ timeout: 30_000 });
  await subjectPage.context().close();
});

test("concerns are shown 25 to a page", async ({ page }) => {
  const tpAdmin = await createPlatformAdmin();
  const reporter = await createAccount("concern-filler");
  const missing = 30 - (await countRows("reports"));
  if (missing > 0) {
    await addManyConcerns(
      reporter,
      Array.from({ length: missing }, (_, made) => `Test concern ${made + 1} with nothing attached.`),
    );
  }
  const tag = randomUUID().slice(0, 8);
  await reportConcern(reporter, { category: "other", body: `Not about a placement or a listing. ${tag}` });

  await signIn(page, tpAdmin.email);
  await page.goto("/admin/concerns");
  const concerns = page.getByRole("main").getByRole("listitem");
  await expect(concerns).toHaveCount(25);
  // A concern that is about nothing in particular says so.
  await expect(concerns.filter({ hasText: tag })).toContainText("Not linked to a placement or a listing");

  const pager = page.getByRole("navigation", { name: "Pages" });
  await expect(pager).toContainText(/Showing 1 to 25 of \d+ concerns/);
  await pager.getByRole("link", { name: "Next page" }).click();
  await expect(page).toHaveURL("/admin/concerns?page=2");
  await expect(pager).toContainText(/Showing 26 to \d+ of \d+ concerns/);
  await page.goto("/admin/concerns?page=99999");
  await expect(page).toHaveURL("/admin/concerns");
});

test("only T-Placement's admins can open the admin pages", async ({ page, browser }) => {
  const tpAdmin = await createPlatformAdmin();
  const { employer, insurance } = await createReadyEmployer("not-admin", uniqueName("Curious Employer"), tpAdmin);
  const adminPages = [
    "/admin",
    "/admin?status=verified",
    "/admin/concerns",
    `/admin/employers/${employer.organisationId}`,
    `/admin/employers/${employer.organisationId}/reject`,
    `/admin/employers/${employer.organisationId}/suspend`,
    `/admin/employers/${employer.organisationId}/documents/${insurance}/check`,
  ];

  // A signed-out visitor is sent to sign in.
  for (const path of adminPages) {
    await page.goto(path);
    await expect(page).toHaveURL(`/sign-in?next=${encodeURIComponent(path)}`);
  }

  // An employer, even about its own organisation, is told it has no access.
  await signIn(page, employer.email);
  for (const path of adminPages) {
    await page.goto(path);
    await expectNoAccess(page);
  }
  await page.goto("/employer");
  await expect(page.getByRole("link", { name: "Employer checks" })).toHaveCount(0);

  // So is someone with an account and no organisation.
  const nobody = await signedInAs(browser, await createAccount("no-role"));
  await nobody.goto(`/admin/employers/${employer.organisationId}`);
  await expectNoAccess(nobody);
  await nobody.context().close();

  // Nor can anyone else move a concern on, even one they raised themselves.
  const concernId = await addConcern(employer, "A concern only T-Placement can close.");
  await expect(setConcernStatus(employer, concernId, "closed")).rejects.toThrow("Only T-Placement admins can do that.");
  expect((await concernRow(concernId)).status).toBe("open");
});

test("someone who stops being an admin while a form is open is refused when they send it", async ({ page }) => {
  const tpAdmin = await createPlatformAdmin();
  const leaving = await createPlatformAdmin("leaving-admin");
  const { employer } = await createReadyEmployer("left-open", uniqueName("Left Open"), tpAdmin);
  const unchecked = await addDocument(employer, "risk_assessment", { fileName: "second-risk-assessment.pdf" });
  const verified = await createVerifiedEmployer("left-open-verified", uniqueName("Left Open Verified"), tpAdmin);

  // Four forms open on four tabs, while still an admin.
  await signIn(page, leaving.email);
  const verifyForm = page;
  await verifyForm.goto(`/admin/employers/${employer.organisationId}`);
  await verifyForm.getByLabel("I have checked this employer's details and read its documents").check();

  const rejectForm = await page.context().newPage();
  await rejectForm.goto(`/admin/employers/${employer.organisationId}/reject`);
  await rejectForm.getByLabel("Reason").fill("No longer mine to decide.");

  const checkForm = await page.context().newPage();
  await checkForm.goto(`/admin/employers/${employer.organisationId}/documents/${unchecked}/check`);
  await expect(checkForm.getByRole("button", { name: "Mark as checked" })).toBeVisible();

  const suspendForm = await page.context().newPage();
  await suspendForm.goto(`/admin/employers/${verified.organisationId}/suspend`);
  await suspendForm.getByLabel("Reason").fill("No longer mine to decide.");

  const tag = randomUUID().slice(0, 8);
  const concernId = await addConcern(employer, `A concern left open on a tab. ${tag}`);
  const concernForm = await page.context().newPage();
  await concernForm.goto("/admin/concerns");
  const concern = concernForm.getByRole("main").getByRole("listitem").filter({ hasText: tag });
  await expect(concern.getByRole("button", { name: "Close" })).toBeVisible();

  await removePlatformAdmin(leaving);

  await verifyForm.getByRole("button", { name: "Verify employer" }).click();
  await expectNoAccess(verifyForm);
  await rejectForm.getByRole("button", { name: "Reject employer" }).click();
  await expectNoAccess(rejectForm);
  await checkForm.getByRole("button", { name: "Mark as checked" }).click();
  await expectNoAccess(checkForm);
  await suspendForm.getByRole("button", { name: "Suspend employer" }).click();
  await expectNoAccess(suspendForm);
  await concern.getByRole("button", { name: "Close" }).click();
  await expectNoAccess(concernForm);

  // Nothing changed.
  expect((await organisationRow(employer.organisationId)).status).toBe("pending");
  expect((await organisationRow(verified.organisationId)).status).toBe("verified");
  const extra = (await documentsOf(employer.organisationId)).find((document) => document.id === unchecked);
  expect(extra?.checked_at).toBeNull();
  expect((await concernRow(concernId)).status).toBe("open");
});

test("an address that is not an employer's, or mixes two employers, gives page not found", async ({ page }) => {
  const tpAdmin = await createPlatformAdmin();
  const { employer } = await createReadyEmployer("mixed-a", uniqueName("Mixed A"), tpAdmin);
  const other = await createEmployer("mixed-b", uniqueName("Mixed B"));
  const othersDocument = await addDocument(other, "insurance");
  const college = await createCollege("not-an-employer");

  await signIn(page, tpAdmin.email);
  for (const path of [
    `/admin/employers/${randomUUID()}`,
    "/admin/employers/not-an-id",
    // A college is an organisation, but not one this page decides about.
    `/admin/employers/${college.id}`,
    `/admin/employers/${college.id}/suspend`,
    `/admin/employers/${randomUUID()}/reject`,
    // A real document under the wrong employer's address.
    `/admin/employers/${employer.organisationId}/documents/${othersDocument}/check`,
    `/admin/employers/${employer.organisationId}/documents/${randomUUID()}/check`,
    `/admin/employers/${employer.organisationId}/documents/not-an-id/check`,
  ]) {
    await page.goto(path);
    await expectPageNotFound(page);
  }
});

test("a document can only be checked once, and insurance only with a date that has not passed", async ({ page, browser }) => {
  const tpAdmin = await createPlatformAdmin();
  const employer = await createEmployer("check-once", uniqueName("Check Once"));
  const insurance = await addDocument(employer, "insurance", { fileName: "certificate.pdf" });
  const checkPath = `/admin/employers/${employer.organisationId}/documents/${insurance}/check`;

  await signIn(page, tpAdmin.email);
  await page.goto(checkPath);
  await expect(page.getByRole("heading", { name: "Check this document" })).toBeVisible();

  // A date that has passed, or no date, is refused before anything is changed.
  await page.getByLabel("Date the insurance runs out").fill(daysFromToday(-2));
  await page.getByRole("button", { name: "Mark as checked" }).click();
  await expect(page.getByText("This date has passed. Insurance that has run out cannot be marked as checked.")).toBeVisible();
  await page.getByLabel("Date the insurance runs out").fill("");
  await page.getByRole("button", { name: "Mark as checked" }).click();
  await expect(page.getByText("Enter the date the insurance runs out, like 31/12/2027")).toBeVisible();
  expect((await documentsOf(employer.organisationId))[0]?.checked_at).toBeNull();

  // A second admin has the same page open and checks it first.
  const secondAdmin = await signedInAs(browser, await createPlatformAdmin("second-admin"));
  await secondAdmin.goto(checkPath);
  await secondAdmin.getByRole("button", { name: "Mark as checked" }).click();
  await expect(secondAdmin).toHaveURL(`/admin/employers/${employer.organisationId}?notice=document-checked`);
  await secondAdmin.context().close();

  await page.getByLabel("Date the insurance runs out").fill(daysFromToday(90));
  await page.getByRole("button", { name: "Mark as checked" }).click();
  await expect(alertSaying(page, "This document has already been checked.")).toBeVisible();

  // From then on the page says so and has nothing to press.
  await page.goto(checkPath);
  await expect(page.getByRole("heading", { name: "This document has already been checked" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Mark as checked" })).toHaveCount(0);
  // The date the first admin confirmed is the one that stands.
  expect((await documentsOf(employer.organisationId))[0]?.expires_on).toBe(daysFromToday(300));
});

// How far the page is wider than the screen. Anything above nothing means it scrolls sideways.
const sidewaysScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test("on a phone, a table of documents scrolls inside its own box and the page stays put", async ({ page, browser }) => {
  const name = uniqueName("Narrow Screen");
  const fileName = "employers-liability-insurance-certificate-2027.pdf";
  const employer = await createEmployer("narrow", name);
  await setSafeguardingLead(employer);
  await addDocument(employer, "insurance", { fileName });
  await addDocument(employer, "risk_assessment");

  // The admin's page. The last column of the table holds a link with words in it that
  // only a screen reader reads; those words once made the whole page scroll sideways.
  const adminPage = await signedInAs(browser, await createPlatformAdmin());
  await adminPage.setViewportSize({ width: 360, height: 740 });
  await adminPage.goto(`/admin/employers/${employer.organisationId}`);
  await expect(adminPage.getByRole("heading", { name, level: 1 })).toBeVisible();
  await expect(adminPage.getByRole("link", { name: `Check this document ${fileName}` })).toBeAttached();
  expect(await sidewaysScroll(adminPage)).toBe(0);
  await adminPage.context().close();

  // The employer's own page, with its links to delete.
  await signIn(page, employer.email);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto(CHECKS);
  await expect(page.getByRole("heading", { name: "Checks and documents", level: 1 })).toBeVisible();
  await expect(page.getByRole("link", { name: `Delete ${fileName}` })).toBeAttached();
  expect(await sidewaysScroll(page)).toBe(0);
});
