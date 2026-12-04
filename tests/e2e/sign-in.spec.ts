import { expect, test } from "@playwright/test";
import { emailLink, emailSubjects } from "./support/mail";
import { createAccount, createEmployer, newEmail, PASSWORD, signIn } from "./support/people";
import { currentRefreshToken, expireAccessToken } from "./support/session";

const alert = (page: import("@playwright/test").Page, text: string) => page.getByRole("alert").filter({ hasText: text });

test("signing in, being sent back to the page you asked for, and signing out", async ({ page }) => {
  const employer = await createEmployer("signin");

  // A private page sends a signed-out visitor to sign in, and remembers where they were going.
  await page.goto("/employer/organisation");
  await expect(page).toHaveURL("/sign-in?next=%2Femployer%2Forganisation");

  await page.getByLabel("Email address").fill(employer.email);
  await page.getByLabel("Password").fill("not the password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(alert(page, "The email address or password is not right.")).toBeVisible();
  // The email address is kept; the password never comes back to the page.
  await expect(page.getByLabel("Email address")).toHaveValue(employer.email);
  await expect(page.getByLabel("Password")).toHaveValue("");

  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/employer/organisation");
  await expect(page.getByRole("heading", { name: employer.organisationName })).toBeVisible();

  // Signed-in people do not see the sign-in page.
  await page.goto("/sign-in");
  await expect(page).toHaveURL("/employer");

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL("/sign-in?notice=signed-out");
  await expect(page.getByRole("status")).toContainText("You have signed out.");
  await page.goto("/employer");
  await expect(page).toHaveURL("/sign-in?next=%2Femployer");
});

test("an address with no account gets the same answer as a wrong password", async ({ page }) => {
  await page.goto("/sign-in");
  await page.getByLabel("Email address").fill(newEmail("nobody"));
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(alert(page, "The email address or password is not right.")).toBeVisible();
});

test("the page to return to cannot be another website", async ({ page }) => {
  const employer = await createEmployer("openredirect");
  for (const next of ["//evil.example/steal", "https://evil.example/", "/\\evil.example"]) {
    await page.goto(`/sign-in?next=${encodeURIComponent(next)}`);
    await page.getByLabel("Email address").fill(employer.email);
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL("/employer");
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/sign-in/);
  }
});

test("signing in with an emailed link", async ({ page }) => {
  const employer = await createEmployer("link");
  await page.goto("/sign-in");
  await page.getByRole("link", { name: "Email me a sign-in link instead" }).click();
  // Both pages have an "Email address" box, so wait for the new page before typing.
  await expect(page.getByRole("heading", { name: "Get a sign-in link" })).toBeVisible();
  await page.getByLabel("Email address").fill(employer.email);
  await page.getByRole("button", { name: "Email me a link" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();

  const link = await emailLink(employer.email, "Your T-Placement sign-in link");
  await page.goto(link.pathname + link.search);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/employer");
});

test("asking for a sign-in link for an address with no account sends nothing and says the same", async ({ page }) => {
  const email = newEmail("ghost");
  await page.goto("/sign-in/link");
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Email me a link" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await expect(page.getByText("If that address has an account")).toBeVisible();
  expect(await emailSubjects(email)).toEqual([]);
});

test("resetting a forgotten password", async ({ page }) => {
  const account = await createEmployer("reset");
  await page.goto("/forgot-password");
  await page.getByLabel("Email address").fill(account.email);
  await page.getByRole("button", { name: "Email me a link" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();

  const link = await emailLink(account.email, "Reset your T-Placement password");
  await page.goto(link.pathname + link.search);
  await page.getByRole("button", { name: "Choose a new password" }).click();
  await expect(page.getByRole("heading", { name: "Choose a new password" })).toBeVisible();

  await page.getByLabel("New password").fill("short");
  await page.getByRole("button", { name: "Save password" }).click();
  await expect(page.getByText("Choose a password with at least 10 characters")).toBeVisible();

  const newPassword = "three random words here";
  await page.getByLabel("New password").fill(newPassword);
  await page.getByRole("button", { name: "Save password" }).click();
  await expect(page).toHaveURL("/employer?notice=password-saved");
  await expect.poll(() => emailSubjects(account.email)).toContain("Your T-Placement password was changed");

  // The old password is dead, the new one works.
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByLabel("Email address").fill(account.email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(alert(page, "The email address or password is not right.")).toBeVisible();
  await page.getByLabel("Password").fill(newPassword);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/employer");
});

test("changing your name and password from the account page", async ({ page }) => {
  const account = await createAccount("account", "Old Name");
  await signIn(page, account.email);
  await page.goto("/account");

  // Characters that show as nothing are not a name.
  await page.getByLabel("Full name").fill("\u2800\u2800\u2800");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByText("Enter your full name")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Full name")).toHaveValue("Old Name");

  await page.getByLabel("Full name").fill("New Name");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByRole("status")).toContainText("Your details have been saved.");
  await expect(page.getByLabel("Full name")).toHaveValue("New Name");

  await page.getByLabel("Current password").fill("wrong password here");
  await page.getByLabel("New password").fill("another good password");
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByText("Your current password is not right.").first()).toBeVisible();

  await page.getByLabel("Current password").fill(PASSWORD);
  await page.getByLabel("New password").fill("another good password");
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByRole("status")).toContainText("Your password has been saved.");
});

test("a session whose access token has run out is refreshed on the next page load", async ({ page, context }) => {
  const employer = await createEmployer("refresh");
  await signIn(page, employer.email);
  const before = await expireAccessToken(context);

  await page.goto("/employer/organisation");
  await expect(page.getByRole("heading", { name: employer.organisationName })).toBeVisible();
  expect(await currentRefreshToken(context)).not.toBe(before.refreshToken);

  // And again when the first thing that happens is a form post rather than a page load.
  await page.goto("/account");
  const second = await expireAccessToken(context);
  await page.getByLabel("Full name").fill("Still Signed In");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByRole("status")).toContainText("Your details have been saved.");
  expect(await currentRefreshToken(context)).not.toBe(second.refreshToken);
  await page.goto("/employer");
  await expect(page.getByRole("heading", { name: "Hello, Still" })).toBeVisible();
});

test("a menu link followed after the session has ended goes to sign-in, and signing in comes back", async ({ page, context }) => {
  const employer = await createEmployer("ended-link");
  await signIn(page, employer.email);
  await page.goto("/employer");
  await page.evaluate(() => {
    (window as unknown as { stillHere?: boolean }).stillHere = true;
  });
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });

  // The session ends while the page is open (signed out in another tab, say).
  await context.clearCookies();
  await page.getByRole("navigation").getByRole("link", { name: "Organisation" }).click();
  await expect(page).toHaveURL("/sign-in?next=%2Femployer%2Forganisation");
  await expect(page.getByLabel("Email address")).toBeVisible();
  // The move is made in the page, as it is on the live site: the answer is a redirect, and
  // the page follows it without being loaded again, so a mark left on it is still there.
  // If the redirect could not be followed, Next.js would log an error and load the whole
  // page instead.
  expect(await page.evaluate(() => (window as unknown as { stillHere?: boolean }).stillHere)).toBe(true);
  expect(problems).toEqual([]);

  await page.getByLabel("Email address").fill(employer.email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/employer/organisation");
  await expect(page.getByRole("heading", { name: employer.organisationName })).toBeVisible();
});

test("signing out works even when the access token has run out", async ({ page, context }) => {
  const employer = await createEmployer("expired-signout");
  await signIn(page, employer.email);
  await expireAccessToken(context);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL("/sign-in?notice=signed-out");
  expect(await currentRefreshToken(context)).toBeNull();
  await page.goto("/employer");
  await expect(page).toHaveURL("/sign-in?next=%2Femployer");
});

test("a signed-out session stays signed out even if its cookie comes back", async ({ page, context }) => {
  const employer = await createEmployer("signout-race");
  await signIn(page, employer.email);
  const sessionCookie = (await context.cookies()).find((cookie) => cookie.name === "tp-session")!;

  // A second tab, left open on a form.
  const otherTab = await context.newPage();
  await otherTab.goto("/account");
  await expect(otherTab.getByLabel("Full name")).toHaveValue("Sam Tester");

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL("/sign-in?notice=signed-out");

  // A page that was still loading when "Sign out" was pressed can hand the browser the old
  // session cookie again. The sign-in token inside it is genuine and has not run out, so
  // only our own record of the sign-out can refuse it.
  await context.addCookies([sessionCookie]);
  await page.goto("/employer");
  await expect(page).toHaveURL("/sign-in?next=%2Femployer");
  expect(await currentRefreshToken(context)).toBeNull();

  // The same for a form sent from the tab that was left open.
  await context.addCookies([sessionCookie]);
  await otherTab.getByLabel("Full name").fill("Changed After Signing Out");
  await otherTab.getByRole("button", { name: "Save name" }).click();
  await expect(otherTab).toHaveURL(/\/sign-in/);

  // Signing in again is a new session and works as usual. The name was not changed.
  await signIn(page, employer.email);
  await page.goto("/account");
  await expect(page.getByLabel("Full name")).toHaveValue("Sam Tester");
});
