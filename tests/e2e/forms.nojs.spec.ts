import { expect, test } from "@playwright/test";
import { emailLink } from "./support/mail";
import { createAccount, createEmployer, newEmail, PASSWORD } from "./support/people";

// These run with JavaScript switched off (see playwright.config.ts). College networks,
// old devices and slow connections all make "the scripts have not arrived" a normal state,
// so every form has to work as a plain web form.

test("signing in and out with no JavaScript", async ({ page }) => {
  const employer = await createEmployer("nojs-signin");
  await page.goto("/employer");
  await expect(page).toHaveURL("/sign-in?next=%2Femployer");

  await page.getByLabel("Email address").fill(employer.email);
  await page.getByLabel("Password").fill("not the password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "The email address or password is not right." })).toBeVisible();
  await expect(page.getByLabel("Email address")).toHaveValue(employer.email);
  await expect(page.getByLabel("Password")).toHaveValue("");

  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/employer");
  await expect(page.getByRole("heading", { name: "Hello, Sam" })).toBeVisible();

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL("/sign-in?notice=signed-out");
  await page.goto("/employer");
  await expect(page).toHaveURL("/sign-in?next=%2Femployer");
});

test("signing up, confirming and setting up an organisation with no JavaScript", async ({ page }) => {
  const email = newEmail("nojs-signup");
  await page.goto("/sign-up");
  await page.getByLabel("Work email address").fill(email);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();

  const link = await emailLink(email, "Confirm your email address");
  await page.goto(link.pathname + link.search);
  await page.getByRole("button", { name: "Confirm my email address" }).click();
  await expect(page.getByRole("heading", { name: "Finish creating your account" })).toBeVisible();

  // Nothing filled in: each problem is explained beside its box.
  await page.getByRole("button", { name: "Save and continue" }).click();
  await expect(page.getByText("Enter your full name")).toBeVisible();
  await page.getByLabel("Full name").fill("Noor Example");
  await page.getByLabel("Choose a password").fill("short");
  await page.getByRole("button", { name: "Save and continue" }).click();
  await expect(page.getByText("Choose a password with at least 10 characters")).toBeVisible();
  await expect(page.getByLabel("Full name")).toHaveValue("Noor Example");
  await expect(page.getByLabel("Choose a password")).toHaveValue("");

  await page.getByLabel("Choose a password").fill(PASSWORD);
  await page.getByRole("button", { name: "Save and continue" }).click();
  await expect(page.getByRole("heading", { name: "Set up your organisation" })).toBeVisible();

  // A half-filled form comes back with its answers kept and each problem explained.
  await page.getByLabel("Organisation name").fill("No Script Engineering Ltd");
  await page.getByLabel("Postcode").fill("not a postcode");
  await page.getByRole("button", { name: "Set up organisation" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "There is a problem" })).toBeVisible();
  await expect(page.getByText("Enter a full UK postcode, like SG18 8RH")).toBeVisible();
  await expect(page.getByText("Enter the first line of the address")).toBeVisible();
  await expect(page.getByLabel("Organisation name")).toHaveValue("No Script Engineering Ltd");
  await expect(page.getByLabel("Postcode")).toHaveValue("not a postcode");

  await page.getByLabel("Address line 1").fill("2 Example Road");
  await page.getByLabel("Town or city").fill("Oxford");
  await page.getByLabel("Postcode").fill("OX1 1AA");
  await page.getByLabel("Region").selectOption("south_east");
  await page.getByRole("button", { name: "Set up organisation" }).click();
  await expect(page).toHaveURL(/\/employer\?notice=organisation-created$/);
  await expect(page.getByRole("heading", { name: "Hello, Noor" })).toBeVisible();
});

test("editing account details with no JavaScript", async ({ page }) => {
  const account = await createAccount("nojs-account", "Before Change");
  await page.goto("/sign-in");
  await page.getByLabel("Email address").fill(account.email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/get-started");

  await page.goto("/account");
  // Characters that show as nothing are not a name.
  await page.getByLabel("Full name").fill("\u2800\u2800\u2800");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByText("Enter your full name")).toBeVisible();
  await page.goto("/account");
  await expect(page.getByLabel("Full name")).toHaveValue("Before Change");

  await page.getByLabel("Full name").fill("After Change");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByRole("status")).toContainText("Your details have been saved.");
  await expect(page.getByLabel("Full name")).toHaveValue("After Change");
});
