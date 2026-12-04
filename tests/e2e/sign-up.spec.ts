import { expect, test } from "@playwright/test";
import { emailLink } from "./support/mail";
import { newEmail, PASSWORD } from "./support/people";

test("an employer signs up, confirms their email, chooses a password and sets up their organisation", async ({ page, browser }) => {
  const email = newEmail("signup");

  await page.goto("/sign-up");
  // Only the address is asked for here: the name comes once the address has been proved.
  await expect(page.getByLabel("Full name")).toHaveCount(0);
  await page.getByLabel("Work email address").fill(email);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();

  // The link is opened in a different browser from the one that asked for it, as it would
  // be if someone signed up on a laptop and read their email on a phone.
  const link = await emailLink(email, "Confirm your email address");
  expect(link.pathname).toBe("/auth/confirm");
  const phone = await browser.newContext();
  const mobile = await phone.newPage();
  await mobile.goto(link.pathname + link.search);

  // Opening the link does nothing by itself: the button has to be pressed.
  await expect(mobile.getByRole("heading", { name: "Confirm it is you" })).toBeVisible();
  await mobile.getByRole("button", { name: "Confirm my email address" }).click();

  await expect(mobile.getByRole("heading", { name: "Finish creating your account" })).toBeVisible();
  await expect(mobile.getByLabel("Full name")).toHaveValue("");
  await mobile.getByLabel("Full name").fill("Priya Example");
  await mobile.getByLabel("Choose a password").fill(PASSWORD);
  await mobile.getByRole("button", { name: "Save and continue" }).click();

  await expect(mobile.getByRole("heading", { name: "Set up your organisation" })).toBeVisible();
  await expect(mobile.getByRole("status")).toContainText("Your account is ready");

  // Leaving the form empty explains what is missing, field by field.
  await mobile.getByRole("button", { name: "Set up organisation" }).click();
  await expect(mobile.getByRole("alert").filter({ hasText: "There is a problem" })).toBeVisible();
  await expect(mobile.getByText("Enter your organisation's name")).toBeVisible();
  await expect(mobile.locator("p", { hasText: "Choose a region" })).toBeVisible();

  await mobile.getByLabel("Organisation name").fill("Example Engineering Ltd");
  await mobile.getByLabel("Address line 1").fill("1 Example Street");
  await mobile.getByLabel("Town or city").fill("Bedford");
  await mobile.getByLabel("Postcode").fill("mk401ab");
  await mobile.getByLabel("Region").selectOption("east_of_england");
  await mobile.getByLabel("Companies House number").fill("1234567");
  await mobile.getByRole("button", { name: "Set up organisation" }).click();

  await expect(mobile).toHaveURL(/\/employer\?notice=organisation-created$/);
  await expect(mobile.getByRole("heading", { name: "Hello, Priya" })).toBeVisible();
  await expect(mobile.getByText("waiting to be verified").first()).toBeVisible();

  await mobile.getByRole("link", { name: "See your organisation's details" }).click();
  await expect(mobile.getByRole("heading", { name: "Example Engineering Ltd" })).toBeVisible();
  await expect(mobile.getByText("1 Example Street, Bedford, MK40 1AB")).toBeVisible();
  await expect(mobile.getByText("01234567")).toBeVisible();

  // The link cannot be used a second time.
  const again = await browser.newContext();
  const replay = await again.newPage();
  await replay.goto(link.pathname + link.search);
  await replay.getByRole("button", { name: "Confirm my email address" }).click();
  await expect(replay.getByRole("alert").filter({ hasText: "expired or has already been used" })).toBeVisible();

  // And the password they chose signs them in.
  await page.goto("/sign-in");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Hello, Priya" })).toBeVisible();
});

test("signing up with an address that already has an account says the same thing and sends a sign-in link", async ({ page }) => {
  const email = newEmail("existing");
  // First sign-up creates the account.
  await page.goto("/sign-up");
  await page.getByLabel("Work email address").fill(email);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  const link = await emailLink(email, "Confirm your email address");
  await page.goto(link.pathname + link.search);
  await page.getByRole("button", { name: "Confirm my email address" }).click();
  await expect(page.getByRole("heading", { name: "Finish creating your account" })).toBeVisible();
  await page.context().clearCookies();

  // Someone tries to sign up with it again.
  await page.goto("/sign-up");
  await page.getByLabel("Work email address").fill(email);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  const signInLink = await emailLink(email, "Your T-Placement sign-in link");
  expect(signInLink.searchParams.get("type")).toBe("magiclink");
});
