import dns from "node:dns/promises";
import net from "node:net";
import { test } from "@playwright/test";

// Temporary. On the CI machine the sign-in page's background requests (the ones Next.js
// makes for the links on the page) are reported as failed, and on other machines they are
// not. This prints what happens to them, so the reason is known before anything is changed.
// It checks nothing and is removed as soon as the reason is known.

function canConnect(host: string, port: number): Promise<string> {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    socket.setTimeout(2000);
    socket.once("connect", () => {
      socket.destroy();
      resolve("connects");
    });
    socket.once("timeout", () => {
      socket.destroy();
      resolve("times out");
    });
    socket.once("error", (error) => resolve(`fails: ${error.message}`));
  });
}

test("probe: the sign-in page's background requests", async ({ page, request, baseURL }) => {
  const origin = baseURL ?? "";
  const port = Number(new URL(origin).port);
  const lines: string[] = [];
  const started = Date.now();
  const at = () => `${String(Date.now() - started).padStart(5)}ms`;
  const short = (url: string) => url.replace(origin, "");
  const background = (url: string) => url.includes("_rsc=") || url.includes("probe=");

  try {
    lines.push(`localhost resolves to ${JSON.stringify(await dns.lookup("localhost", { all: true }))}`);
    lines.push(`127.0.0.1:${port} ${await canConnect("127.0.0.1", port)}`);
    lines.push(`[::1]:${port} ${await canConnect("::1", port)}`);

    // What the browser itself says about each request that does not finish.
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Network.enable");
    const urls = new Map<string, string>();
    cdp.on("Network.requestWillBeSent", (event) => urls.set(event.requestId, event.request.url));
    cdp.on("Network.loadingFailed", (event) => {
      lines.push(
        `${at()} CDP-FAILED ${short(urls.get(event.requestId) ?? "?")} error=${event.errorText} canceled=${event.canceled} blocked=${event.blockedReason} cors=${event.corsErrorStatus?.corsError}`,
      );
    });

    await page.addInitScript(() => {
      for (const name of ["online", "offline", "pagehide", "pageshow", "beforeunload", "visibilitychange"]) {
        window.addEventListener(name, () => console.info(`PROBE-EVENT ${name} ${document.visibilityState}`));
      }
    });
    page.on("request", (r) => {
      if (background(r.url())) lines.push(`${at()} REQ    ${short(r.url())} segment=${r.headers()["next-router-segment-prefetch"]}`);
    });
    page.on("response", (r) => {
      if (!background(r.url())) return;
      const h = r.headers();
      lines.push(
        `${at()} RES    ${r.status()} ${short(r.url())} type=${h["content-type"]} length=${h["content-length"]} encoding=${h["content-encoding"]} transfer=${h["transfer-encoding"]} connection=${h["connection"]} location=${h["location"]}`,
      );
    });
    page.on("requestfinished", (r) => {
      if (background(r.url())) lines.push(`${at()} DONE   ${short(r.url())}`);
    });
    page.on("requestfailed", (r) => lines.push(`${at()} FAILED ${short(r.url())} ${r.failure()?.errorText} (${r.resourceType()})`));
    page.on("framenavigated", (f) => lines.push(`${at()} NAV    ${short(f.url())} main=${f === page.mainFrame()}`));
    page.on("console", (m) => {
      if (m.type() === "error" || m.type() === "warning" || m.text().startsWith("PROBE-EVENT")) {
        lines.push(`${at()} CONSOLE ${m.type()} ${m.text().slice(0, 300)}`);
      }
    });
    page.on("pageerror", (error) => lines.push(`${at()} PAGEERROR ${String(error).slice(0, 300)}`));

    // 1. Just watch the page, as the failing test does, but for longer.
    await page.goto("/sign-in");
    lines.push(`${at()} goto returned`);
    await page.evaluate(() => document.fonts.ready);
    lines.push(`${at()} fonts ready`);
    await page.waitForTimeout(3000);
    lines.push(`${at()} watched for 3s. online=${await page.evaluate(() => navigator.onLine)} visibility=${await page.evaluate(() => document.visibilityState)}`);

    // 2. The same kind of request made by hand from the page: once reading the answer,
    //    once leaving it unread.
    const byHand = await page.evaluate(async () => {
      const out: string[] = [];
      const headers = { rsc: "1", "next-router-prefetch": "1" };
      for (const [label, read] of [["read", true], ["unread", false]] as const) {
        const began = performance.now();
        try {
          const response = await fetch(`/sign-up?probe=${label}`, { headers, priority: "low" });
          const size = read ? (await response.text()).length : -1;
          out.push(
            `by hand (${label}): ${response.status} type=${response.headers.get("content-type")} redirected=${response.redirected} size=${size} in ${Math.round(performance.now() - began)}ms`,
          );
        } catch (error) {
          out.push(`by hand (${label}): threw ${String(error)} after ${Math.round(performance.now() - began)}ms`);
        }
      }
      try {
        const response = await fetch("/sign-up?probe=html");
        out.push(`by hand (html): ${response.status} type=${response.headers.get("content-type")} size=${(await response.text()).length}`);
      } catch (error) {
        out.push(`by hand (html): threw ${String(error)}`);
      }
      return out;
    });
    lines.push(...byHand.map((line) => `${at()} ${line}`));
    await page.waitForTimeout(1500);
    lines.push(`${at()} waited 1.5s after the requests by hand`);

    // 3. The same request from outside the browser.
    const outside = await request.get("/sign-up?probe=outside", {
      headers: { rsc: "1", "next-router-prefetch": "1" },
      maxRedirects: 0,
    });
    const body = await outside.body().catch((error: unknown) => `body failed: ${String(error)}`);
    lines.push(
      `outside the browser: ${outside.status()} headers=${JSON.stringify(outside.headers())} size=${typeof body === "string" ? body : body.length}`,
    );
  } finally {
    console.log(lines.map((line) => `PROBE ${line}`).join("\n"));
  }
});
