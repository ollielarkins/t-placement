import { expect, test, type Page } from "@playwright/test";
import { createEmployer, PASSWORD, signIn } from "./support/people";

// Collects anything the browser refused to load or run because of the Content-Security-Policy.
async function watchForBlockedContent(page: Page): Promise<string[]> {
  const blocked: string[] = [];
  page.on("console", (message) => {
    if (/Content Security Policy/i.test(message.text())) blocked.push(message.text());
  });
  await page.exposeFunction("reportBlockedContent", (detail: string) => {
    blocked.push(detail);
  });
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      const report = (window as unknown as { reportBlockedContent: (detail: string) => void }).reportBlockedContent;
      report(`${event.violatedDirective} blocked ${event.blockedURI || "inline content"} on ${location.pathname}`);
    });
  });
  return blocked;
}

test("every page comes with the security headers", async ({ page }) => {
  const response = await page.goto("/sign-in");
  const headers = response!.headers();

  const csp = headers["content-security-policy"] ?? "";
  const nonce = /script-src 'self' 'nonce-([^']+)' 'strict-dynamic'/.exec(csp)?.[1];
  expect(nonce, `script-src with a nonce, in: ${csp}`).toBeTruthy();
  expect(csp).toContain("default-src 'self'");
  expect(csp).toContain(`style-src 'self' 'nonce-${nonce}'`);
  expect(csp).toContain("connect-src 'self'");
  expect(csp).toContain("object-src 'none'");
  expect(csp).toContain("base-uri 'self'");
  expect(csp).toContain("form-action 'self'");
  expect(csp).toContain("frame-ancestors 'none'");
  expect(csp).not.toContain("unsafe-inline");
  expect(csp).not.toContain("unsafe-eval");

  expect(headers["strict-transport-security"]).toBe("max-age=63072000; includeSubDomains");
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(headers["cross-origin-opener-policy"]).toBe("same-origin");
  expect(headers["permissions-policy"]).toContain("camera=()");
  expect(headers["x-powered-by"]).toBeUndefined();

  // Pages are made for one person at one moment and must never be stored by a shared cache.
  expect(headers["cache-control"]).toMatch(/private|no-store/);

  // The scripts on the page carry the same one-time code as the header.
  const scriptNonces = await page.locator("script").evaluateAll((scripts) => scripts.map((script) => (script as HTMLScriptElement).nonce));
  expect(scriptNonces.length).toBeGreaterThan(0);
  expect(new Set(scriptNonces)).toEqual(new Set([nonce]));
});

test("each response gets its own one-time code", async ({ request }) => {
  const nonceOf = async () => {
    const response = await request.get("/sign-in");
    return /'nonce-([^']+)'/.exec(response.headers()["content-security-policy"] ?? "")?.[1];
  };
  const [first, second] = [await nonceOf(), await nonceOf()];
  expect(first).toBeTruthy();
  expect(first).not.toBe(second);
});

test("redirects, missing pages and refusals carry the headers too", async ({ request }) => {
  const redirect = await request.get("/employer?tab=1", { maxRedirects: 0 });
  expect(redirect.status()).toBe(303);
  expect(new URL(redirect.headers()["location"]!, "http://localhost:3000").pathname).toBe("/sign-in");
  expect(new URL(redirect.headers()["location"]!, "http://localhost:3000").searchParams.get("next")).toBe("/employer?tab=1");
  expect(redirect.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(redirect.headers()["x-frame-options"]).toBe("DENY");

  const missing = await request.get("/no-such-page");
  expect(missing.status()).toBe(404);
  expect(missing.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(missing.headers()["x-content-type-options"]).toBe("nosniff");
  expect(await missing.text()).toContain("Page not found");
});

test("the private parts of the site send signed-out visitors to sign in", async ({ request }) => {
  for (const path of [
    "/employer",
    "/employer/organisation",
    "/employer/anything/else",
    "/admin",
    "/account",
    "/account/new-password",
    "/welcome",
    "/get-started",
    "/coming-soon",
    "/notifications",
    "/files/anything",
  ]) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status(), path).toBe(303);
    expect(response.headers()["location"], path).toContain(`/sign-in?next=${encodeURIComponent(path)}`);
  }
});

test("a form post from another website is refused", async ({ request }) => {
  const fromElsewhere = await request.post("/sign-in", {
    headers: { origin: "https://evil.example" },
    form: { email: "someone@example.test", password: PASSWORD },
    maxRedirects: 0,
  });
  expect(fromElsewhere.status()).toBe(403);
  expect(await fromElsewhere.text()).toBe("This request did not come from T-Placement.");
  expect(fromElsewhere.headers()["set-cookie"]).toBeUndefined();

  // A browser that hides the Origin still says the request came from another site.
  const crossSite = await request.post("/employer/organisation/edit", {
    headers: { "sec-fetch-site": "cross-site" },
    form: { name: "Changed by someone else" },
    maxRedirects: 0,
  });
  expect(crossSite.status()).toBe(403);

  // The same host on another port or scheme is a different origin.
  const otherPort = await request.post("/sign-in", {
    headers: { origin: "http://localhost:4000" },
    form: { email: "someone@example.test", password: PASSWORD },
    maxRedirects: 0,
  });
  expect(otherPort.status()).toBe(403);

  for (const method of ["put", "patch", "delete"] as const) {
    const response = await request[method]("/account", { headers: { origin: "https://evil.example" }, maxRedirects: 0 });
    expect(response.status(), method).toBe(403);
  }
});

test("a signed-in employer's form cannot be posted from another website", async ({ page, context }) => {
  const employer = await createEmployer("csrf");
  await signIn(page, employer.email);

  // The browser sends the session cookie with this request, as it would for a hidden form
  // on a hostile page. Only the Origin gives it away.
  const response = await context.request.post("/employer/organisation/edit", {
    headers: { origin: "https://evil.example" },
    form: { name: "Changed by someone else" },
    maxRedirects: 0,
  });
  expect(response.status()).toBe(403);
  await page.goto("/employer/organisation");
  await expect(page.getByRole("heading", { name: employer.organisationName })).toBeVisible();
});

test("nothing on the site is blocked by its own security policy, and its scripts run", async ({ page }) => {
  const blocked = await watchForBlockedContent(page);
  const employer = await createEmployer("csp");

  for (const path of ["/sign-in", "/sign-in/link", "/sign-up", "/forgot-password", "/no-such-page"]) {
    await page.goto(path);
    await expect(page.locator("h1")).toBeVisible();
  }

  // With scripts running, a form is sent in the background: the page is not reloaded, so
  // a mark left on it is still there afterwards.
  await page.goto("/sign-in");
  await page.evaluate(() => {
    (window as unknown as { stillHere?: boolean }).stillHere = true;
  });
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "There is a problem" })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { stillHere?: boolean }).stillHere)).toBe(true);
  // And the error summary takes the keyboard focus so screen readers announce it.
  await expect(page.getByRole("alert").filter({ hasText: "There is a problem" })).toBeFocused();

  await signIn(page, employer.email);
  for (const path of ["/employer", "/employer/organisation", "/employer/organisation/edit", "/account"]) {
    await page.goto(path);
    await expect(page.locator("h1")).toBeVisible();
  }
  // Moving between pages with the menu links (no full page load) must work too.
  await page.goto("/employer");
  await page.getByRole("navigation").getByRole("link", { name: "Organisation" }).click();
  await expect(page.getByRole("heading", { name: employer.organisationName })).toBeVisible();

  expect(blocked).toEqual([]);
});

test("the security policy is enforced, not just sent", async ({ page }) => {
  const blocked = await watchForBlockedContent(page);
  await page.goto("/sign-in");
  await page.evaluate(() => {
    // An image from another website, a style written straight onto an element, and a script
    // written into the page are the three things an injected piece of HTML would try.
    const image = new Image();
    image.src = "https://images.example/tracker.png";
    document.body.append(image);
    document.body.setAttribute("style", "background: red");
    document.body.insertAdjacentHTML("beforeend", '<img src="/icon.svg" onerror="window.injected = true" onload="window.injected = true">');
  });
  await expect.poll(() => blocked.some((entry) => entry.startsWith("img-src"))).toBe(true);
  await expect.poll(() => blocked.some((entry) => entry.startsWith("style-src"))).toBe(true);
  await expect.poll(() => blocked.some((entry) => entry.startsWith("script-src"))).toBe(true);
  expect(await page.evaluate(() => (window as unknown as { injected?: boolean }).injected)).toBeUndefined();
  expect(await page.locator("body").evaluate((body) => getComputedStyle(body).backgroundColor)).not.toBe("rgb(255, 0, 0)");
});

test("the font and styles really load", async ({ page }) => {
  // Everything the page asks for that does not arrive, with the browser's reason.
  const failed: string[] = [];
  page.on("requestfailed", (request) => {
    const reason = request.failure()?.errorText ?? "failed";
    // Next.js fetches the pages behind the links in the background. On some machines
    // (GitHub's among them) Chromium marks such a fetch as aborted although the page's
    // script has read the whole of a good answer: it is reported as cancelled where it
    // would otherwise be reported as finished, and everything carries on as normal.
    // A fetch marked that way is not a font or a style that failed to load.
    if (request.resourceType() === "fetch" && reason === "net::ERR_ABORTED") return;
    failed.push(`${reason} ${request.url()}`);
  });
  page.on("response", (response) => {
    if (response.status() >= 400) failed.push(`${response.status()} ${response.url()}`);
  });
  await page.goto("/sign-in");
  await page.evaluate(() => document.fonts.ready);
  const font = await page.locator("body").evaluate((body) => getComputedStyle(body).fontFamily);
  expect(font).toMatch(/Inter/i);
  expect(await page.evaluate(() => [...document.fonts].some((face) => face.status === "loaded"))).toBe(true);
  // The primary button is teal with navy text, as in the brand.
  const button = page.getByRole("button", { name: "Sign in" });
  expect(await button.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe("rgb(0, 178, 169)");
  expect(failed).toEqual([]);
});
