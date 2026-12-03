import { expect, test } from "@playwright/test";
import { createEmployer, signIn } from "./support/people";
import {
  alertSaying,
  cardTitled,
  checkStep,
  documentsOf,
  inWords,
  organisationRow,
  pdfFile,
  pngFile,
  storedFilesOf,
  TEN_MB,
  textFileNamed,
} from "./support/trust";
import { createPlatformAdmin, daysFromToday, setOrganisationStatus } from "./support/world";

// The checks pages with JavaScript switched off (see playwright.config.ts): every step,
// including uploading a file, has to work as a plain web form.

const CHECKS = "/employer/organisation/verification";

test("giving us everything we need with no JavaScript", async ({ page }) => {
  const employer = await createEmployer("nojs-checks");
  await signIn(page, employer.email);
  await page.goto(CHECKS);
  await expect(page.getByRole("heading", { name: "Checks and documents", level: 1 })).toBeVisible();

  // The safeguarding lead: a missing answer is explained and the rest is kept.
  await page.getByRole("link", { name: "Add a safeguarding lead" }).click();
  await expect(page.getByRole("heading", { name: "Safeguarding lead", level: 1 })).toBeVisible();
  await page.getByLabel("Full name").fill("Jo Safeguard");
  await page.getByRole("button", { name: "Save safeguarding lead" }).click();
  await expect(alertSaying(page, "There is a problem. Check the answers below.")).toBeVisible();
  await expect(page.getByText("Enter the safeguarding lead's email address")).toBeVisible();
  await expect(page.getByLabel("Full name")).toHaveValue("Jo Safeguard");
  await page.getByLabel("Email address").fill("jo.safeguard@example.test");
  await page.getByRole("button", { name: "Save safeguarding lead" }).click();
  await expect(page).toHaveURL(`${CHECKS}?notice=safeguarding-lead-saved`);
  await expect(page.getByRole("status")).toContainText("Your safeguarding lead has been saved.");
  await expect(checkStep(page, "A safeguarding lead").getByText("Done", { exact: true })).toBeVisible();

  // Insurance: first with no date, then with a file that is not what it says, then right.
  const expires = daysFromToday(200);
  await page.getByRole("link", { name: "Upload a certificate" }).click();
  await expect(page.getByRole("heading", { name: "Upload your insurance certificate" })).toBeVisible();
  await page.getByLabel("Certificate").setInputFiles(pdfFile("certificate.pdf"));
  await page.getByRole("button", { name: "Upload certificate" }).click();
  await expect(alertSaying(page, "There is a problem. Check the answers below.")).toBeVisible();
  await expect(page.getByText("Enter the date the insurance runs out, like 31/12/2027")).toBeVisible();

  await page.getByLabel("Date the insurance runs out").fill(expires);
  await page.getByLabel("Certificate").setInputFiles(textFileNamed("certificate.pdf"));
  await page.getByRole("button", { name: "Upload certificate" }).click();
  await expect(page.getByText("Upload a PDF, JPG or PNG. If your document is in Word, save it as a PDF first.")).toBeVisible();
  await expect(page.getByLabel("Date the insurance runs out")).toHaveValue(expires);
  expect(await documentsOf(employer.organisationId)).toEqual([]);
  expect(await storedFilesOf(employer.organisationId)).toEqual([]);

  await page.getByLabel("Certificate").setInputFiles(pdfFile("certificate.pdf"));
  await page.getByRole("button", { name: "Upload certificate" }).click();
  await expect(page).toHaveURL(`${CHECKS}?notice=insurance-uploaded`);
  await expect(page.getByRole("status")).toContainText("Your insurance certificate has been uploaded. We will check it.");
  const insurance = checkStep(page, "Employer's liability insurance");
  await expect(insurance.getByText("Waiting for us to check", { exact: true })).toBeVisible();
  await expect(insurance.getByRole("row").filter({ hasText: "certificate.pdf" })).toContainText(inWords(expires));

  // The risk assessment, as a picture.
  await page.getByRole("link", { name: "Upload a risk assessment" }).click();
  await expect(page.getByRole("heading", { name: "Upload your risk assessment" })).toBeVisible();
  await page.getByLabel("Risk assessment").setInputFiles(pngFile("risk-assessment-scan.png"));
  await page.getByRole("button", { name: "Upload risk assessment" }).click();
  await expect(page).toHaveURL(`${CHECKS}?notice=risk-assessment-uploaded`);
  await expect(cardTitled(page, "Where things stand")).toContainText("You have given us everything we need.");
  expect((await documentsOf(employer.organisationId)).map((document) => [document.kind, document.file_name])).toEqual([
    ["insurance", "certificate.pdf"],
    ["risk_assessment", "risk-assessment-scan.png"],
  ]);

  // Deleting a document, with its step to confirm on.
  await page.getByRole("link", { name: "Delete risk-assessment-scan.png" }).click();
  await expect(page.getByRole("heading", { name: "Delete this document?" })).toBeVisible();
  await page.getByRole("button", { name: "Delete document" }).click();
  await expect(page).toHaveURL(`${CHECKS}?notice=document-deleted`);
  await expect(page.getByRole("status")).toContainText("The document has been deleted.");
  expect((await documentsOf(employer.organisationId)).map((document) => document.file_name)).toEqual(["certificate.pdf"]);
  expect(await storedFilesOf(employer.organisationId)).toHaveLength(1);

  // After we say no, asking us to look again is a plain button.
  await setOrganisationStatus(await createPlatformAdmin(), employer.organisationId, "rejected", "Upload a risk assessment.");
  await page.goto(CHECKS);
  await expect(cardTitled(page, "Where things stand")).toContainText("Reason: Upload a risk assessment.");
  await page.getByRole("button", { name: "Ask us to check again" }).click();
  await expect(page).toHaveURL(`${CHECKS}?notice=sent-for-checking`);
  await expect(page.getByRole("status")).toContainText("We have been asked to check your organisation again.");
  expect((await organisationRow(employer.organisationId)).status).toBe("pending");
});

test("a file that is too big is refused with a clear message, with no JavaScript", async ({ page }) => {
  const employer = await createEmployer("nojs-too-big");
  const expires = daysFromToday(200);
  await signIn(page, employer.email);
  await page.goto(`${CHECKS}/insurance`);
  await expect(page.getByRole("heading", { name: "Upload your insurance certificate" })).toBeVisible();

  // One byte over 10 MB: the server looks at the size before reading the file.
  await page.getByLabel("Date the insurance runs out").fill(expires);
  await page.getByLabel("Certificate").setInputFiles(pdfFile("one-byte-over.pdf", TEN_MB + 1));
  await page.getByRole("button", { name: "Upload certificate" }).click();
  await expect(page.getByText("That file is too big. The limit is 10 MB.")).toBeVisible();
  await expect(page.getByLabel("Date the insurance runs out")).toHaveValue(expires);

  // Far too big for the form to be read at all: the person comes back to the same page
  // and is told the same thing, instead of seeing an error page.
  await page.getByLabel("Certificate").setInputFiles(pdfFile("far-too-big.pdf", 12 * 1024 * 1024));
  await page.getByRole("button", { name: "Upload certificate" }).click();
  await expect(page).toHaveURL(`${CHECKS}/insurance?problem=too-big`);
  await expect(page.getByRole("heading", { name: "Upload your insurance certificate" })).toBeVisible();
  await expect(alertSaying(page, "That file is too big. The limit is 10 MB.")).toContainText(
    "Nothing was uploaded. Choose a smaller file and try again.",
  );

  expect(await documentsOf(employer.organisationId)).toEqual([]);
  expect(await storedFilesOf(employer.organisationId)).toEqual([]);

  // A file of a sensible size then goes through from that same page.
  await page.getByLabel("Date the insurance runs out").fill(expires);
  await page.getByLabel("Certificate").setInputFiles(pdfFile("certificate.pdf"));
  await page.getByRole("button", { name: "Upload certificate" }).click();
  await expect(page).toHaveURL(`${CHECKS}?notice=insurance-uploaded`);
  expect((await documentsOf(employer.organisationId)).map((document) => document.file_name)).toEqual(["certificate.pdf"]);
});
