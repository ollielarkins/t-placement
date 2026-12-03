import { randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import { adminClient, clientFor } from "./stack";

// Made-up people for the tests. Every address ends in @example.test, which can never be
// a real mailbox.

export const PASSWORD = "correct horse battery";

export function newEmail(label: string): string {
  return `${label}-${randomUUID().slice(0, 8)}@example.test`;
}

// An account that already exists and is confirmed, with a password. For tests that are
// not about signing up.
export async function createAccount(label: string, fullName = "Sam Tester") {
  return createAccountAt(newEmail(label), fullName);
}

// The same, at an address the test chooses (a student at their college's address, or
// someone an invitation was sent to).
export async function createAccountAt(email: string, fullName = "Sam Tester") {
  const { data, error } = await adminClient().auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
    user_metadata: { full_name: fullName },
  });
  if (error || !data.user) throw new Error(`Could not create ${email}: ${error?.message}`);
  return { id: data.user.id, email, password: PASSWORD, fullName };
}

export type Account = Awaited<ReturnType<typeof createAccountAt>>;

// An account that has already set up an employer organisation (not yet verified).
export async function createEmployer(label: string, organisationName = "Test Engineering Ltd") {
  const account = await createAccount(label);
  const client = await clientFor(account.email, account.password);
  const { data, error } = await client.rpc("create_employer_organisation", {
    p_name: organisationName,
    p_postcode: "MK40 1AB",
    p_region: "east_of_england",
    p_address_line1: "1 Test Street",
    p_town: "Bedford",
  });
  if (error) throw new Error(`Could not create the organisation: ${error.message}`);
  return { ...account, organisationId: data as string, organisationName };
}

export type Employer = Awaited<ReturnType<typeof createEmployer>>;

export async function signIn(page: Page, email: string, password: string = PASSWORD) {
  await page.goto("/sign-in");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).not.toHaveURL(/\/sign-in/);
}
