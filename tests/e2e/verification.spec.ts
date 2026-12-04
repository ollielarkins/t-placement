import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { createAccount, createEmployer, signIn } from "./support/people";
import {
  alertSaying,
  cardTitled,
  checkDocument,
  checkStep,
  createReadyEmployer,
  documentsOf,
  emptyFolder,
  expectNoAccess,
  expectPageNotFound,
  fillFolder,
  inWords,
  jpgFile,
  notificationsFor,
  organisationRow,
  pdfFile,
  pngFile,
  setColleagueRole,
  setInsuranceExpiry,
  signedInAs,
  storedFilesOf,
  storedFileTypes,
  TEN_MB,
  textFileNamed,
  todayInUk,
  uniqueName,
} from "./support/trust";
import {
  addColleague,
  addDocument,
  createPlatformAdmin,
  daysFromToday,
  setOrganisationStatus,
  setSafeguardingLead,
  verifyEmployer,
} from "./support/world";

// The checks an employer goes through before T-Placement verifies it: a safeguarding lead,
// insurance and a risk assessment. These stories follow an organisation's admin giving us
// each thing, and everyone who must not be able to.

const CHECKS = "/employer/organisation/verification";

// The warning at the top of every page for a verified employer without insurance in date.
const NO_INSURANCE = "We do not have a checked insurance certificate for your organisation that is in date.";

const STEPS = {
  number: "A Companies House or registered charity number",
  lead: "A safeguarding lead",
  insurance: "Employer's liability insurance",
  riskAssessment: "A risk assessment",
};

test("an organisation admin gives us everything we need, one step at a time", async ({ page }) => {
  const employer = await createEmployer("checks");
  await signIn(page, employer.email);

  // The organisation page says what is needed and links to the checks.
  await page.goto("/employer/organisation");
  await expect(cardTitled(page, "Checks and documents")).toContainText(
    "Before students can see your listings we need a safeguarding lead, your employer's liability insurance and a risk assessment.",
  );
  await page.getByRole("link", { name: "See your checks and documents" }).click();
  await expect(page.getByRole("heading", { name: "Checks and documents", level: 1 })).toBeVisible();
  await expect(page).toHaveURL(CHECKS);

  const standing = cardTitled(page, "Where things stand");
  await expect(standing.getByText("Waiting to be verified", { exact: true })).toBeVisible();
  await expect(standing).toContainText("We cannot verify your organisation yet.");
  await expect(checkStep(page, STEPS.number).getByText("Recommended", { exact: true })).toBeVisible();
  for (const title of [STEPS.lead, STEPS.insurance, STEPS.riskAssessment]) {
    await expect(checkStep(page, title).getByText("To do", { exact: true })).toBeVisible();
  }

  // Step 2: the safeguarding lead. A wrong answer is explained and what was typed is kept.
  await page.getByRole("link", { name: "Add a safeguarding lead" }).click();
  await expect(page.getByRole("heading", { name: "Safeguarding lead", level: 1 })).toBeVisible();
  await expect(page.getByText("The person colleges and T-Placement contact about a student's safety or welfare.")).toBeVisible();
  await page.getByLabel("Full name").fill("Jo Safeguard");
  await page.getByLabel("Email address").fill("jo at example");
  await page.getByRole("button", { name: "Save safeguarding lead" }).click();
  await expect(page.getByText("Enter an email address in the correct format, like name@example.com")).toBeVisible();
  await expect(page.getByLabel("Full name")).toHaveValue("Jo Safeguard");
  await page.getByLabel("Email address").fill("jo.safeguard@example.test");
  await page.getByLabel("Phone number").fill("01234 567890");
  await page.getByRole("button", { name: "Save safeguarding lead" }).click();
  await expect(page).toHaveURL(`${CHECKS}?notice=safeguarding-lead-saved`);
  await expect(page.getByRole("status")).toContainText("Your safeguarding lead has been saved.");
  const lead = checkStep(page, STEPS.lead);
  await expect(lead.getByText("Done", { exact: true })).toBeVisible();
  await expect(lead).toContainText("Jo Safeguard");
  await expect(lead).toContainText("jo.safeguard@example.test");
  await expect(lead).toContainText("01234 567890");

  // Step 3: insurance, as a PDF. It needs a file and a date that has not passed.
  const expires = daysFromToday(200);
  await page.getByRole("link", { name: "Upload a certificate" }).click();
  await expect(page.getByRole("heading", { name: "Upload your insurance certificate" })).toBeVisible();
  await page.getByRole("button", { name: "Upload certificate" }).click();
  await expect(page.getByText("Choose a file to upload.")).toBeVisible();
  await expect(page.getByText("Enter the date the insurance runs out, like 31/12/2027")).toBeVisible();

  await page.getByLabel("Certificate").setInputFiles(pdfFile("Insurance certificate 2027.pdf"));
  await page.getByLabel("Date the insurance runs out").fill(daysFromToday(-1));
  await page.getByRole("button", { name: "Upload certificate" }).click();
  await expect(page.getByText("The date the insurance runs out must be in the future")).toBeVisible();
  await expect(page.getByLabel("Date the insurance runs out")).toHaveValue(daysFromToday(-1));
  expect(await documentsOf(employer.organisationId)).toEqual([]);

  // A browser never keeps a chosen file when a form comes back, so it is chosen again.
  await page.getByLabel("Certificate").setInputFiles(pdfFile("Insurance certificate 2027.pdf"));
  await page.getByLabel("Date the insurance runs out").fill(expires);
  await page.getByRole("button", { name: "Upload certificate" }).click();
  await expect(page).toHaveURL(`${CHECKS}?notice=insurance-uploaded`);
  await expect(page.getByRole("status")).toContainText("Your insurance certificate has been uploaded. We will check it.");
  const insurance = checkStep(page, STEPS.insurance);
  await expect(insurance.getByText("Waiting for us to check", { exact: true })).toBeVisible();
  const certificate = insurance.getByRole("row").filter({ hasText: "Insurance certificate 2027.pdf" });
  await expect(certificate).toContainText(inWords(todayInUk()));
  await expect(certificate).toContainText(inWords(expires));
  await expect(certificate).toContainText("Waiting to be checked");

  // Step 4: the risk assessment. This one is a picture that calls itself a PDF: it is
  // taken for what it really is.
  await page.getByRole("link", { name: "Upload a risk assessment" }).click();
  await expect(page.getByRole("heading", { name: "Upload your risk assessment" })).toBeVisible();
  await page.getByLabel("Risk assessment").setInputFiles({ ...pngFile("Workshop risk assessment.pdf"), mimeType: "application/pdf" });
  await page.getByRole("button", { name: "Upload risk assessment" }).click();
  await expect(page).toHaveURL(`${CHECKS}?notice=risk-assessment-uploaded`);
  await expect(page.getByRole("status")).toContainText("Your risk assessment has been uploaded. We will check it.");
  const riskAssessment = checkStep(page, STEPS.riskAssessment);
  await expect(riskAssessment.getByText("Waiting for us to check", { exact: true })).toBeVisible();
  await expect(riskAssessment.getByRole("row").filter({ hasText: "Workshop risk assessment.png" })).toContainText("Waiting to be checked");

  // Nothing is left for the employer to do.
  await expect(standing).toContainText("You have given us everything we need.");
  await expect(standing.getByText("Waiting to be verified", { exact: true })).toBeVisible();

  // A newer certificate can be added at any time: this one is a photo.
  const later = daysFromToday(400);
  await page.getByRole("link", { name: "Upload a new certificate" }).click();
  await expect(page.getByRole("heading", { name: "Upload your insurance certificate" })).toBeVisible();
  await page.getByLabel("Certificate").setInputFiles(jpgFile("certificate photo.jpeg"));
  await page.getByLabel("Date the insurance runs out").fill(later);
  await page.getByRole("button", { name: "Upload certificate" }).click();
  await expect(page).toHaveURL(`${CHECKS}?notice=insurance-uploaded`);
  await expect(insurance.getByRole("row").filter({ hasText: "certificate photo.jpg" })).toContainText(inWords(later));

  // What was saved: the cleaned names, and paths made only of ids.
  const documents = await documentsOf(employer.organisationId);
  expect(documents.map((document) => [document.kind, document.file_name, document.expires_on, document.checked_at])).toEqual([
    ["insurance", "Insurance certificate 2027.pdf", expires, null],
    ["risk_assessment", "Workshop risk assessment.png", null, null],
    ["insurance", "certificate photo.jpg", later, null],
  ]);
  const id = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
  const [pdf, png, jpg] = documents.map((document) => {
    expect(document.storage_path).toMatch(new RegExp(`^${employer.organisationId}/${id}\\.(pdf|png|jpg)$`));
    return document.storage_path.slice(37);
  });
  expect(pdf).toMatch(/\.pdf$/);
  expect(png).toMatch(/\.png$/);
  expect(jpg).toMatch(/\.jpg$/);
  // Storage was told the type each file really is, not the type the browser claimed.
  expect(await storedFileTypes(employer.organisationId)).toEqual({
    [pdf!]: "application/pdf",
    [png!]: "image/png",
    [jpg!]: "image/jpeg",
  });
  expect((await organisationRow(employer.organisationId)).employer).toMatchObject({
    safeguarding_lead_name: "Jo Safeguard",
    safeguarding_lead_email: "jo.safeguard@example.test",
    safeguarding_lead_phone: "01234 567890",
  });
});

test("an uploaded file comes back as a download and as nothing else", async ({ page }) => {
  const employer = await createEmployer("download");
  await signIn(page, employer.email);
  await page.goto(`${CHECKS}/risk-assessment`);
  await expect(page.getByRole("heading", { name: "Upload your risk assessment" })).toBeVisible();

  // The name pretends to be a program. The file is a PDF, so that is what comes back.
  const file = pdfFile("site risk assessment.PDF.exe");
  await page.getByLabel("Risk assessment").setInputFiles({ ...file, mimeType: "application/octet-stream" });
  await page.getByRole("button", { name: "Upload risk assessment" }).click();
  await expect(page).toHaveURL(`${CHECKS}?notice=risk-assessment-uploaded`);
  const [document] = await documentsOf(employer.organisationId);
  expect(document?.file_name).toBe("site risk assessment.PDF.pdf");

  const downloading = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download site risk assessment.PDF.pdf" }).click();
  expect((await downloading).suggestedFilename()).toBe("site risk assessment.PDF.pdf");

  const response = await page.context().request.get(`/files/${document?.id}`);
  expect(response.status()).toBe(200);
  const headers = response.headers();
  expect(headers["content-type"]).toBe("application/pdf");
  expect(headers["content-disposition"]).toBe(
    `attachment; filename="site risk assessment.PDF.pdf"; filename*=UTF-8''site%20risk%20assessment.PDF.pdf`,
  );
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["cache-control"]).toBe("private, no-store");
  // If a browser ever showed the file instead of saving it, it could do nothing.
  expect(headers["content-security-policy"]).toBe("default-src 'none'; sandbox; frame-ancestors 'none'");
  expect(headers["cross-origin-resource-policy"]).toBe("same-origin");
  expect(Buffer.compare(await response.body(), file.buffer)).toBe(0);

  // An address that is not a document's gives away nothing.
  for (const unknown of [randomUUID(), "not-an-id", `${document?.id}.pdf`]) {
    const missing = await page.context().request.get(`/files/${unknown}`);
    expect(missing.status(), unknown).toBe(404);
    expect(await missing.text()).toBe("File not found. It may have been deleted, or you may not have access to it.");
  }
});

test("a file that is not what its name says, or is too big, is refused", async ({ page }) => {
  const employer = await createEmployer("refused");
  await signIn(page, employer.email);
  await page.goto(`${CHECKS}/risk-assessment`);
  await expect(page.getByRole("heading", { name: "Upload your risk assessment" })).toBeVisible();
  const fileBox = page.getByLabel("Risk assessment");
  const upload = page.getByRole("button", { name: "Upload risk assessment" });

  const wrongType = page.getByText("Upload a PDF, JPG or PNG. If your document is in Word, save it as a PDF first.");

  // A text file that has been renamed.
  await fileBox.setInputFiles(textFileNamed("risk-assessment.pdf"));
  await upload.click();
  await expect(wrongType).toBeVisible();

  // A web page dressed as a picture. (The box is emptied each time the form comes back,
  // which is how the test knows this answer is the new one.)
  await fileBox.setInputFiles({ name: "photo.png", mimeType: "image/png", buffer: Buffer.from("<html><script>alert(1)</script></html>") });
  await upload.click();
  await expect(fileBox).toHaveValue("");
  await expect(wrongType).toBeVisible();

  // One byte over 10 MB. With JavaScript on, the browser says so before anything is sent
  // and empties the box. (The no-JavaScript tests cover the server saying the same.)
  await fileBox.setInputFiles(pdfFile("huge.pdf", TEN_MB + 1));
  await expect(alertSaying(page, "That file is too big. The limit is 10 MB. Choose a smaller file.")).toBeVisible();
  await expect(fileBox).toHaveValue("");
  await upload.click();
  await expect(page.getByText("Choose a file to upload.")).toBeVisible();

  expect(await documentsOf(employer.organisationId)).toEqual([]);
  expect(await storedFilesOf(employer.organisationId)).toEqual([]);

  // Exactly 10 MB is allowed.
  await fileBox.setInputFiles(pdfFile("exactly-ten-megabytes.pdf", TEN_MB));
  await expect(alertSaying(page, "That file is too big.")).toHaveCount(0);
  await upload.click();
  await expect(page).toHaveURL(`${CHECKS}?notice=risk-assessment-uploaded`);
  expect((await documentsOf(employer.organisationId)).map((document) => document.file_name)).toEqual(["exactly-ten-megabytes.pdf"]);

  // Deleted again through the page, so the test leaves nothing big behind.
  await page.getByRole("link", { name: "Delete exactly-ten-megabytes.pdf" }).click();
  await expect(page.getByRole("heading", { name: "Delete this document?" })).toBeVisible();
  await page.getByRole("button", { name: "Delete document" }).click();
  await expect(page).toHaveURL(`${CHECKS}?notice=document-deleted`);
  expect(await storedFilesOf(employer.organisationId)).toEqual([]);
});

test("another employer cannot see, download or delete an organisation's documents", async ({ page, browser }) => {
  const [owner, other] = await Promise.all([createEmployer("docs-owner"), createEmployer("docs-other", "Other Works Ltd")]);
  const [theirs, mine] = await Promise.all([addDocument(owner, "insurance"), addDocument(other, "risk_assessment")]);

  await signIn(page, other.email);
  await page.goto(`${CHECKS}/documents/${theirs}/delete`);
  await expectPageNotFound(page);
  await page.goto(`${CHECKS}/documents/not-an-id/delete`);
  await expectPageNotFound(page);

  const download = await page.context().request.get(`/files/${theirs}`);
  expect(download.status()).toBe(404);
  expect(await download.text()).toBe("File not found. It may have been deleted, or you may not have access to it.");

  // Sending the other organisation's document to the delete form deletes nothing.
  await page.goto(`${CHECKS}/documents/${mine}/delete`);
  await expect(page.getByRole("heading", { name: "Delete this document?" })).toBeVisible();
  await page.locator('input[name="document_id"]').evaluate((input, id) => {
    (input as HTMLInputElement).value = id;
  }, theirs);
  await page.getByRole("button", { name: "Delete document" }).click();
  await expect(alertSaying(page, "That document no longer exists.")).toBeVisible();
  expect((await documentsOf(owner.organisationId)).map((document) => document.id)).toEqual([theirs]);
  expect(await storedFilesOf(owner.organisationId)).toHaveLength(1);
  expect((await documentsOf(other.organisationId)).map((document) => document.id)).toEqual([mine]);

  // Someone with an account and no organisation gets the same answer.
  const outsider = await signedInAs(browser, await createAccount("no-organisation"));
  expect((await outsider.context().request.get(`/files/${theirs}`)).status()).toBe(404);
  await outsider.context().close();

  // The organisation's own people can download it.
  const ownerPage = await signedInAs(browser, owner);
  expect((await ownerPage.context().request.get(`/files/${theirs}`)).status()).toBe(200);
  await ownerPage.context().close();
});

test("a member who is not an admin sees everything and can change nothing", async ({ page }) => {
  const employer = await createEmployer("member-view");
  await setSafeguardingLead(employer);
  const documentId = await addDocument(employer, "insurance");
  const member = await addColleague(employer, "plain-member");

  await signIn(page, member.email);
  await page.goto(CHECKS);
  await expect(page.getByRole("heading", { name: "Checks and documents", level: 1 })).toBeVisible();

  // The same facts as an admin sees.
  await expect(checkStep(page, STEPS.lead)).toContainText("Jo Safeguard");
  await expect(checkStep(page, STEPS.insurance).getByRole("row").filter({ hasText: "insurance-certificate.pdf" })).toContainText(
    "Waiting to be checked",
  );
  await expect(checkStep(page, STEPS.riskAssessment).getByText("To do", { exact: true })).toBeVisible();
  expect((await page.context().request.get(`/files/${documentId}`)).status()).toBe(200);

  // Told who can change things, and given nothing to press.
  await expect(page.getByText("Only your organisation's admins can change anything on this page")).toBeVisible();
  for (const name of [/^Upload/, /safeguarding lead$/, /^Delete/, /organisation's details$/]) {
    await expect(page.getByRole("main").getByRole("link", { name })).toHaveCount(0);
  }
  await expect(page.getByRole("main").getByRole("button")).toHaveCount(0);

  // The pages with the forms on are closed to them.
  for (const path of ["/safeguarding-lead", "/insurance", "/risk-assessment", `/documents/${documentId}/delete`]) {
    await page.goto(CHECKS + path);
    await expectNoAccess(page);
  }
  await page.goto("/employer/organisation/edit");
  await expectNoAccess(page);
});

test("someone who stops being an admin while a form is open is refused when they send it", async ({ page }) => {
  const employer = await createEmployer("demoted");
  const colleague = await addColleague(employer, "second-admin", "admin");
  const documentId = await addDocument(employer, "risk_assessment");
  await setOrganisationStatus(await createPlatformAdmin(), employer.organisationId, "rejected", "We could not read the certificate.");

  // Four forms open at once, each on its own tab, while still an admin.
  await signIn(page, colleague.email);
  const leadForm = page;
  await leadForm.goto(`${CHECKS}/safeguarding-lead`);
  await leadForm.getByLabel("Full name").fill("Jo Safeguard");
  await leadForm.getByLabel("Email address").fill("jo.safeguard@example.test");

  const uploadForm = await page.context().newPage();
  await uploadForm.goto(`${CHECKS}/insurance`);
  await uploadForm.getByLabel("Certificate").setInputFiles(pdfFile());
  await uploadForm.getByLabel("Date the insurance runs out").fill(daysFromToday(200));

  const deleteForm = await page.context().newPage();
  await deleteForm.goto(`${CHECKS}/documents/${documentId}/delete`);
  await expect(deleteForm.getByRole("heading", { name: "Delete this document?" })).toBeVisible();

  const checksPage = await page.context().newPage();
  await checksPage.goto(CHECKS);
  await expect(checksPage.getByRole("button", { name: "Ask us to check again" })).toBeVisible();

  await setColleagueRole(employer, employer.organisationId, colleague, "member");

  await leadForm.getByRole("button", { name: "Save safeguarding lead" }).click();
  await expect(alertSaying(leadForm, "Only your organisation's admins can change the safeguarding lead.")).toBeVisible();
  await uploadForm.getByRole("button", { name: "Upload certificate" }).click();
  await expect(alertSaying(uploadForm, "Only your organisation's admins can upload documents.")).toBeVisible();
  await deleteForm.getByRole("button", { name: "Delete document" }).click();
  await expect(alertSaying(deleteForm, "Only your organisation's admins can delete documents.")).toBeVisible();
  await checksPage.getByRole("button", { name: "Ask us to check again" }).click();
  await expect(alertSaying(checksPage, "Only your organisation's admins can ask us to check again.")).toBeVisible();

  // Nothing changed.
  const organisation = await organisationRow(employer.organisationId);
  expect(organisation.status).toBe("rejected");
  expect(organisation.employer.safeguarding_lead_name).toBeNull();
  expect((await documentsOf(employer.organisationId)).map((document) => document.id)).toEqual([documentId]);
  expect(await storedFilesOf(employer.organisationId)).toHaveLength(1);
});

test("a document can be deleted until we have checked it, and never after", async ({ page }) => {
  const employer = await createEmployer("delete");
  const tpAdmin = await createPlatformAdmin();
  const old = await addDocument(employer, "insurance", { fileName: "old-certificate.pdf" });
  const current = await addDocument(employer, "insurance", { fileName: "new-certificate.pdf" });
  await signIn(page, employer.email);
  await page.goto(CHECKS);

  // Deleting has a step to confirm on, and Cancel there deletes nothing.
  await page.getByRole("link", { name: "Delete old-certificate.pdf" }).click();
  await expect(page.getByRole("heading", { name: "Delete this document?" })).toBeVisible();
  await expect(page.getByRole("main")).toContainText("old-certificate.pdf");
  await expect(page.getByRole("main")).toContainText("The file will be deleted for good. You cannot undo this.");
  await page.getByRole("link", { name: "Cancel" }).click();
  await expect(page).toHaveURL(CHECKS);
  expect(await documentsOf(employer.organisationId)).toHaveLength(2);

  await page.getByRole("link", { name: "Delete old-certificate.pdf" }).click();
  await expect(page.getByRole("heading", { name: "Delete this document?" })).toBeVisible();
  await page.getByRole("button", { name: "Delete document" }).click();
  await expect(page).toHaveURL(`${CHECKS}?notice=document-deleted`);
  await expect(page.getByRole("status")).toContainText("The document has been deleted.");
  await expect(page.getByText("old-certificate.pdf")).toHaveCount(0);
  // The row and the file are both gone.
  const left = await documentsOf(employer.organisationId);
  expect(left.map((document) => document.id)).toEqual([current]);
  expect(await storedFilesOf(employer.organisationId)).toEqual([left[0]?.storage_path.slice(37)]);
  expect((await page.context().request.get(`/files/${old}`)).status()).toBe(404);

  // We check the other one while its delete page is open: pressing Delete is refused.
  await page.getByRole("link", { name: "Delete new-certificate.pdf" }).click();
  await expect(page.getByRole("heading", { name: "Delete this document?" })).toBeVisible();
  await checkDocument(tpAdmin, current);
  await page.getByRole("button", { name: "Delete document" }).click();
  await expect(alertSaying(page, "This document has been checked by T-Placement and can no longer be deleted.")).toBeVisible();

  // From then on there is nothing to press.
  await page.goto(CHECKS);
  const insurance = checkStep(page, STEPS.insurance);
  await expect(insurance.getByText("Done", { exact: true })).toBeVisible();
  await expect(insurance.getByRole("row").filter({ hasText: "new-certificate.pdf" })).toContainText(`Checked on ${inWords(todayInUk())}`);
  await expect(page.getByRole("link", { name: "Delete new-certificate.pdf" })).toHaveCount(0);
  await page.goto(`${CHECKS}/documents/${current}/delete`);
  await expect(page.getByRole("heading", { name: "This document cannot be deleted" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Delete document" })).toHaveCount(0);

  expect((await documentsOf(employer.organisationId)).map((document) => document.id)).toEqual([current]);
  expect(await storedFilesOf(employer.organisationId)).toHaveLength(1);
  expect((await page.context().request.get(`/files/${current}`)).status()).toBe(200);
});

test("after we say no, an admin reads why and asks us to check again", async ({ page, browser }) => {
  const employer = await createEmployer("rejected");
  const member = await addColleague(employer, "rejected-member");
  const tpAdmin = await createPlatformAdmin();
  await setSafeguardingLead(employer);
  await addDocument(employer, "insurance");
  await addDocument(employer, "risk_assessment");
  const reason = "The insurance certificate is in the name of a different company.";
  await setOrganisationStatus(tpAdmin, employer.organisationId, "rejected", reason);

  // A member reads the reason and is told who can act on it.
  const memberPage = await signedInAs(browser, member);
  await memberPage.goto(CHECKS);
  const memberStanding = cardTitled(memberPage, "Where things stand");
  await expect(memberStanding).toContainText(`Reason: ${reason}`);
  await expect(memberStanding).toContainText("Only your organisation's admins can change what the reason asks for and ask us to check again.");
  await expect(memberPage.getByRole("button", { name: "Ask us to check again" })).toHaveCount(0);
  await memberPage.context().close();

  await signIn(page, employer.email);
  await page.goto(CHECKS);
  const standing = cardTitled(page, "Where things stand");
  await expect(standing.getByText("Not verified", { exact: true })).toBeVisible();
  await expect(standing).toContainText("We could not verify your organisation.");
  await expect(standing).toContainText(`Reason: ${reason}`);

  // While rejected, the name and numbers can still be corrected.
  await page.goto("/employer/organisation/edit");
  await expect(page.getByLabel("Organisation name")).toHaveValue(employer.organisationName);

  await page.goto(CHECKS);
  await page.getByRole("button", { name: "Ask us to check again" }).click();
  await expect(page).toHaveURL(`${CHECKS}?notice=sent-for-checking`);
  await expect(page.getByRole("status")).toContainText("We have been asked to check your organisation again.");
  await expect(standing.getByText("Waiting to be verified", { exact: true })).toBeVisible();
  await expect(standing).toContainText("You have given us everything we need.");
  await expect(standing).toContainText(`The reason we gave last time: ${reason}`);
  await expect(page.getByRole("button", { name: "Ask us to check again" })).toHaveCount(0);

  expect((await organisationRow(employer.organisationId)).status).toBe("pending");
  // T-Placement's admins are told there is something to look at.
  expect(await notificationsFor(tpAdmin, "organisation_resubmitted")).toContainEqual({ organisation_id: employer.organisationId });
});

test("insurance that is about to run out, or has, is flagged at the top with what to do", async ({ page, browser }) => {
  const employer = await createEmployer("expiring");
  const member = await addColleague(employer, "expiring-member");
  const tpAdmin = await createPlatformAdmin();
  await setSafeguardingLead(employer);
  const soon = daysFromToday(10);
  const certificate = await addDocument(employer, "insurance", { expiresOn: soon });
  const riskAssessment = await addDocument(employer, "risk_assessment");
  await checkDocument(tpAdmin, certificate);
  await checkDocument(tpAdmin, riskAssessment);
  await setOrganisationStatus(tpAdmin, employer.organisationId, "verified");

  await signIn(page, employer.email);
  await page.goto(CHECKS);
  const standing = cardTitled(page, "Where things stand");
  await expect(standing.getByText("Verified", { exact: true })).toBeVisible();
  await expect(standing).toContainText(`We verified your organisation on ${inWords(todayInUk())}. You can publish listings.`);

  // Ten days to go.
  await expect(page.getByText(`Your employer's liability insurance runs out on ${inWords(soon)}`)).toBeVisible();
  await expect(page.getByRole("main")).toContainText("Upload your new certificate before then.");
  await expect(page.getByText(NO_INSURANCE)).toHaveCount(0);

  // The date passes.
  const yesterday = daysFromToday(-1);
  await setInsuranceExpiry(certificate, yesterday);
  await page.reload();
  await expect(page.getByText(`Your employer's liability insurance ran out on ${inWords(yesterday)}`)).toBeVisible();
  const insurance = checkStep(page, STEPS.insurance);
  await expect(insurance.getByText("To do", { exact: true })).toBeVisible();
  await expect(insurance.getByRole("row").filter({ hasText: "insurance-certificate.pdf" })).toContainText(`Expired on ${inWords(yesterday)}`);
  await expect(insurance).toContainText("The insurance we have for you has run out, so we need your new certificate.");
  // Every page says what that stops, at the top.
  await page.goto("/employer");
  await expect(page.getByText(NO_INSURANCE)).toBeVisible();
  await page.goto(CHECKS);

  // A member is told to ask an admin; they have nothing to press.
  const memberPage = await signedInAs(browser, member);
  await memberPage.goto(CHECKS);
  await expect(memberPage.getByText(`Your employer's liability insurance ran out on ${inWords(yesterday)}`)).toBeVisible();
  await expect(memberPage.getByRole("main")).toContainText("Ask one of your organisation's admins to upload the new certificate.");
  await expect(memberPage.getByRole("link", { name: "Upload a certificate" })).toHaveCount(0);
  await memberPage.context().close();

  // The admin follows the link in the warning and uploads the new certificate.
  await page.getByRole("link", { name: "Upload a certificate" }).click();
  await expect(page.getByRole("heading", { name: "Upload your insurance certificate" })).toBeVisible();
  await page.getByLabel("Certificate").setInputFiles(pdfFile("renewed-certificate.pdf"));
  await page.getByLabel("Date the insurance runs out").fill(daysFromToday(365));
  await page.getByRole("button", { name: "Upload certificate" }).click();
  await expect(page).toHaveURL(`${CHECKS}?notice=insurance-uploaded`);
  await expect(page.getByRole("main")).toContainText(`You uploaded a new certificate on ${inWords(todayInUk())}. It is waiting to be checked.`);
  await expect(insurance.getByText("Waiting for us to check", { exact: true })).toBeVisible();
  await expect(page.getByText(NO_INSURANCE)).toBeVisible();

  // Once we have checked it, the warning at the top goes.
  const [renewed] = (await documentsOf(employer.organisationId)).filter(
    (document) => document.kind === "insurance" && document.checked_at === null,
  );
  await checkDocument(tpAdmin, String(renewed?.id));
  await page.reload();
  await expect(page.getByText(NO_INSURANCE)).toHaveCount(0);
});

test("a new name before we have verified an organisation means its documents are checked again", async ({ page }) => {
  const tpAdmin = await createPlatformAdmin();
  const { employer } = await createReadyEmployer("renamed-early", uniqueName("First Name Works"), tpAdmin);
  await signIn(page, employer.email);
  await page.goto(CHECKS);
  await expect(checkStep(page, STEPS.insurance)).toContainText(`Checked on ${inWords(todayInUk())}`);

  // The edit page says so before anything is saved.
  await page.goto("/employer/organisation/edit");
  await expect(page.getByText("A new name or number means we check your documents again")).toBeVisible();
  // Saving the same name changes nothing.
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page).toHaveURL("/employer/organisation?notice=organisation-saved");
  expect((await documentsOf(employer.organisationId)).every((document) => document.checked_at !== null)).toBe(true);

  await page.goto("/employer/organisation/edit");
  await page.getByLabel("Organisation name").fill(uniqueName("Second Name Works"));
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page).toHaveURL("/employer/organisation?notice=organisation-saved");
  expect((await documentsOf(employer.organisationId)).every((document) => document.checked_at === null)).toBe(true);
  await page.goto(CHECKS);
  for (const step of [STEPS.insurance, STEPS.riskAssessment]) {
    await expect(checkStep(page, step)).toContainText("Waiting to be checked");
  }
});

test("once we have verified an organisation its name and numbers are fixed", async ({ page }) => {
  const employer = await createEmployer("fixed-identity", "Fixed Name Engineering Ltd");
  await signIn(page, employer.email);

  // Before we have checked anything the numbers can be added and changed.
  await page.goto(CHECKS);
  await page.getByRole("link", { name: "Add a number to your organisation's details" }).click();
  await expect(page.getByRole("heading", { name: "Change your organisation's details" })).toBeVisible();
  await page.getByLabel("Companies House number").fill("01234567");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page).toHaveURL("/employer/organisation?notice=organisation-saved");
  await page.goto(CHECKS);
  const registration = checkStep(page, STEPS.number);
  await expect(registration.getByText("Done", { exact: true })).toBeVisible();
  await expect(registration).toContainText("01234567");
  await expect(page.getByRole("link", { name: "Change your organisation's details" })).toBeVisible();

  await verifyEmployer(employer, await createPlatformAdmin());

  // Now they are text, with how to get them changed, and the form does not send them.
  await page.goto(CHECKS);
  await expect(registration).toContainText("These numbers are fixed now that we have checked your organisation. To change them, email contact@tplacement.co.uk.");
  await expect(page.getByRole("link", { name: "Change your organisation's details" })).toHaveCount(0);

  await page.goto("/employer/organisation/edit");
  await expect(page.getByRole("heading", { name: "Details we have checked" })).toBeVisible();
  const main = page.getByRole("main");
  await expect(main).toContainText("Fixed Name Engineering Ltd");
  await expect(main).toContainText("01234567");
  await expect(main).toContainText("You cannot change these here because we checked your organisation with them. To change one, email contact@tplacement.co.uk.");
  for (const name of ["name", "companies_house_number", "charity_number"]) {
    await expect(page.locator(`[name="${name}"]`)).toHaveCount(0);
  }

  // The rest can still be changed.
  await page.getByLabel("Town or city").fill("Luton");
  // Even if the three fixed answers are sent anyway, they are left as they were.
  await page.locator("form").filter({ has: page.getByRole("button", { name: "Save changes" }) }).evaluate((form) => {
    for (const [name, value] of [["name", "Another Name Ltd"], ["companies_house_number", "99999999"], ["charity_number", "1234567"]]) {
      const input = document.createElement("input");
      input.type = "hidden";
      input.name = name!;
      input.value = value!;
      form.append(input);
    }
  });
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page).toHaveURL("/employer/organisation?notice=organisation-saved");
  await expect(page.getByRole("heading", { name: "Fixed Name Engineering Ltd" })).toBeVisible();
  await expect(page.getByRole("main")).toContainText("Luton");

  const saved = await organisationRow(employer.organisationId);
  expect(saved.name).toBe("Fixed Name Engineering Ltd");
  expect(saved.employer.companies_house_number).toBe("01234567");
  expect(saved.employer.charity_number).toBeNull();
});

test("when the organisation's folder is full, the page says so and what to do", async ({ page }) => {
  test.slow();
  const employer = await createEmployer("full-folder");
  const files = await fillFolder(employer, 200);
  try {
    await signIn(page, employer.email);
    await page.goto(`${CHECKS}/risk-assessment`);
    await expect(page.getByRole("heading", { name: "Upload your risk assessment" })).toBeVisible();
    await page.getByLabel("Risk assessment").setInputFiles(pdfFile("risk-assessment.pdf"));
    await page.getByRole("button", { name: "Upload risk assessment" }).click();
    await expect(
      alertSaying(page, "Your organisation has reached the limit of 200 files. Delete documents you no longer need, then try again."),
    ).toBeVisible();
    expect(await documentsOf(employer.organisationId)).toEqual([]);
    expect(await storedFilesOf(employer.organisationId)).toHaveLength(200);
  } finally {
    await emptyFolder(files);
  }
});

test("a signed-out visitor is sent to sign in", async ({ page }) => {
  const employer = await createEmployer("signed-out-checks");
  const documentId = await addDocument(employer, "insurance");

  for (const path of [CHECKS, `${CHECKS}/insurance`, `${CHECKS}/documents/${documentId}/delete`]) {
    await page.goto(path);
    await expect(page).toHaveURL(`/sign-in?next=${encodeURIComponent(path)}`);
  }

  // A download address answers with the way to the sign-in page, never with the file.
  const response = await page.context().request.get(`/files/${documentId}`, { maxRedirects: 0 });
  expect(response.status()).toBe(303);
  expect(response.headers()["location"]).toContain(`/sign-in?next=${encodeURIComponent(`/files/${documentId}`)}`);
  expect(await response.text()).not.toContain("%PDF");
});
