import { expect, type Browser, type Page } from "@playwright/test";
import { signIn, type Account } from "./people";
import { adminClient } from "./stack";
import { actingAs } from "./world";

// Helpers for the tests of checks and documents, the team pages and T-Placement's own
// admin pages. Everything here is made up: no real files, people or organisations.

// ---------------------------------------------------------------------------
// Small files, made in the test
// ---------------------------------------------------------------------------

export type TestFile = { name: string; mimeType: string; buffer: Buffer };

export const TEN_MB = 10 * 1024 * 1024;

const PDF_START = "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n";

// A file that starts the way a PDF does. `size` pads it to an exact number of bytes.
export function pdfFile(name = "insurance-certificate.pdf", size?: number): TestFile {
  const start = Buffer.from(PDF_START, "latin1");
  const buffer = size === undefined ? start : Buffer.concat([start, Buffer.alloc(Math.max(0, size - start.length), 0x20)]);
  return { name, mimeType: "application/pdf", buffer };
}

// A real PNG, one pixel across.
export function pngFile(name = "scan.png"): TestFile {
  const buffer = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
    "base64",
  );
  return { name, mimeType: "image/png", buffer };
}

// The first and last bytes of a JPEG with a little in between.
export function jpgFile(name = "photo.jpg"): TestFile {
  const buffer = Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]),
    Buffer.alloc(64, 0x00),
    Buffer.from([0xff, 0xd9]),
  ]);
  return { name, mimeType: "image/jpeg", buffer };
}

// Plain words in a file that claims, by its name and type, to be something else.
export function textFileNamed(name: string, mimeType = "application/pdf"): TestFile {
  return { name, mimeType, buffer: Buffer.from("This is not really a PDF. It is a text file with a new name.\n", "utf8") };
}

// ---------------------------------------------------------------------------
// People
// ---------------------------------------------------------------------------

// A second browser, signed in as someone else, for stories with two people in them.
export async function signedInAs(browser: Browser, account: Pick<Account, "email">): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signIn(page, account.email);
  return page;
}

// An organisation admin makes a colleague a plain member (or an admin again), the way the
// team page will.
export async function setColleagueRole(
  admin: Pick<Account, "email" | "password">,
  organisationId: string,
  colleague: Pick<Account, "id">,
  role: "member" | "admin",
) {
  const client = await actingAs(admin);
  const { error } = await client.rpc("set_membership_role", {
    p_organisation_id: organisationId,
    p_user_id: colleague.id,
    p_role: role,
  });
  if (error) throw new Error(`Could not change the colleague's role: ${error.message}`);
}

// Takes away a T-Placement admin's access, as would be done by hand when someone leaves.
export async function removePlatformAdmin(account: Pick<Account, "id">) {
  const { data, error } = await adminClient().from("profiles").update({ role: null }).eq("id", account.id).select("id");
  if (error || data?.length !== 1) throw new Error(`Could not remove the admin role: ${error?.message ?? "no profile row"}`);
}

// ---------------------------------------------------------------------------
// Reading the database, to check what a page did (or did not do)
// ---------------------------------------------------------------------------

export type StoredDocument = {
  id: string;
  kind: string;
  file_name: string;
  storage_path: string;
  expires_on: string | null;
  checked_at: string | null;
};

export async function documentsOf(organisationId: string): Promise<StoredDocument[]> {
  const { data, error } = await adminClient()
    .from("documents")
    .select("id, kind, file_name, storage_path, expires_on, checked_at")
    .eq("organisation_id", organisationId)
    .order("created_at");
  if (error) throw new Error(`Could not read the documents: ${error.message}`);
  return data as StoredDocument[];
}

// The names of the files in an organisation's folder in Storage.
export async function storedFilesOf(organisationId: string): Promise<string[]> {
  const { data, error } = await adminClient().storage.from("organisation-documents").list(organisationId, { limit: 1000 });
  if (error) throw new Error(`Could not list the files: ${error.message}`);
  return data.map((file) => file.name);
}

export async function organisationRow(organisationId: string) {
  const { data, error } = await adminClient()
    .from("organisations")
    .select("name, status, status_note, verified_at, employer:employers(companies_house_number, charity_number, safeguarding_lead_name, safeguarding_lead_email, safeguarding_lead_phone, insurance_expires_on, risk_assessment_on)")
    .eq("id", organisationId)
    .single();
  if (error) throw new Error(`Could not read the organisation: ${error.message}`);
  return data as unknown as {
    name: string;
    status: string;
    status_note: string | null;
    verified_at: string | null;
    employer: {
      companies_house_number: string | null;
      charity_number: string | null;
      safeguarding_lead_name: string | null;
      safeguarding_lead_email: string | null;
      safeguarding_lead_phone: string | null;
      insurance_expires_on: string | null;
      risk_assessment_on: string | null;
    };
  };
}

// ---------------------------------------------------------------------------
// What a refusal looks like
// ---------------------------------------------------------------------------

export async function expectPageNotFound(page: Page) {
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
}

export async function expectNoAccess(page: Page) {
  await expect(page.getByRole("heading", { name: "You do not have access to this page" })).toBeVisible();
}

// Dates the way the pages write them: "3 December 2026".
export function inWords(date: string): string {
  const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  return `${day} ${months[month - 1]} ${year}`;
}
