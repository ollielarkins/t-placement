import { test } from "@playwright/test";

// Temporary. On the CI machine the browser reports the sign-in page's background requests
// (the ones Next.js makes for the links on the page) as cancelled, a few milliseconds after
// a good answer has arrived. This prints what the page's own script does with each answer,
// to see whether the script cancels them or the browser only reports it that way.
// It checks nothing and is removed as soon as the reason is known.

test("probe: the sign-in page's background requests", async ({ page, baseURL }) => {
  const origin = baseURL ?? "";
  const lines: string[] = [];
  const started = Date.now();
  const at = () => `${String(Date.now() - started).padStart(5)}ms`;
  const short = (url: string) => url.replace(origin, "");

  try {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Network.enable");
    const urls = new Map<string, string>();
    const background = (requestId: string) => (urls.get(requestId) ?? "").includes("_rsc=");
    cdp.on("Network.requestWillBeSent", (event) => {
      urls.set(event.requestId, event.request.url);
      if (background(event.requestId)) lines.push(`${at()} BROWSER sent      ${short(event.request.url)}`);
    });
    cdp.on("Network.responseReceived", (event) => {
      if (!background(event.requestId)) return;
      const r = event.response;
      lines.push(
        `${at()} BROWSER headers   ${short(r.url)} ${r.status} ${r.protocol} remote=${r.remoteIPAddress}:${r.remotePort} reused=${r.connectionReused} conn=${r.connectionId}`,
      );
    });
    cdp.on("Network.dataReceived", (event) => {
      if (background(event.requestId)) {
        lines.push(`${at()} BROWSER data      ${short(urls.get(event.requestId) ?? "")} decoded=${event.dataLength} encoded=${event.encodedDataLength}`);
      }
    });
    cdp.on("Network.loadingFinished", (event) => {
      if (background(event.requestId)) {
        lines.push(`${at()} BROWSER finished  ${short(urls.get(event.requestId) ?? "")} encoded=${event.encodedDataLength}`);
      }
    });
    cdp.on("Network.loadingFailed", (event) => {
      lines.push(`${at()} BROWSER failed    ${short(urls.get(event.requestId) ?? "?")} ${event.errorText} canceled=${event.canceled}`);
    });

    // Inside the page: every background fetch, each read of its answer, and anything that
    // cancels it, with where in the script the cancel came from.
    await page.addInitScript(() => {
      const zero = performance.now();
      const say = (text: string) => console.info(`PROBE-JS ${String(Math.round(performance.now() - zero)).padStart(5)}ms ${text}`);
      const where = () =>
        (new Error().stack ?? "")
          .split("\n")
          .slice(2, 8)
          .map((line) => line.trim().replace(location.origin, ""))
          .join(" < ");
      const realFetch = window.fetch;
      let count = 0;
      window.fetch = async function (input: RequestInfo | URL, init?: RequestInit) {
        const url = String(input instanceof Request ? input.url : input);
        if (!url.includes("_rsc=")) return realFetch.call(window, input, init);
        count += 1;
        const name = `#${count} ${url.replace(location.origin, "")}`;
        say(`fetch       ${name} signal=${Boolean(init?.signal)}`);
        let response: Response;
        try {
          response = await realFetch.call(window, input, init);
        } catch (error) {
          say(`fetch threw ${name} ${String(error)}`);
          throw error;
        }
        say(`headers     ${name} ${response.status}`);
        const body = response.body;
        if (body) {
          const getReader = body.getReader.bind(body) as () => ReadableStreamDefaultReader<Uint8Array>;
          (body as unknown as { getReader: unknown }).getReader = function () {
            const reader = getReader();
            const read = reader.read.bind(reader);
            reader.read = async function () {
              try {
                const result = await read();
                say(result.done ? `read: done  ${name}` : `read: chunk ${name} ${result.value?.byteLength} bytes`);
                return result;
              } catch (error) {
                say(`read threw  ${name} ${String(error)}`);
                throw error;
              }
            };
            const cancel = reader.cancel.bind(reader);
            reader.cancel = function (reason?: unknown) {
              say(`reader.cancel ${name} from ${where()}`);
              return cancel(reason);
            };
            return reader;
          };
          const cancelBody = body.cancel.bind(body);
          body.cancel = function (reason?: unknown) {
            say(`body.cancel ${name} from ${where()}`);
            return cancelBody(reason);
          };
          const tee = body.tee.bind(body);
          body.tee = function () {
            say(`body.tee    ${name}`);
            return tee();
          };
        }
        return response;
      };
      const abort = AbortController.prototype.abort;
      AbortController.prototype.abort = function (reason?: unknown) {
        say(`AbortController.abort from ${where()}`);
        return abort.call(this, reason);
      };
    });
    page.on("console", (message) => {
      if (message.text().startsWith("PROBE-JS")) lines.push(`${at()} ${message.text()}`);
      else if (message.type() === "error") lines.push(`${at()} CONSOLE error ${message.text().slice(0, 300)}`);
    });
    page.on("pageerror", (error) => lines.push(`${at()} PAGEERROR ${String(error).slice(0, 300)}`));

    await page.goto("/sign-in");
    lines.push(`${at()} goto returned`);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(2500);

    // What the browser's own timing records say about each of them afterwards.
    const timings = await page.evaluate(() =>
      (performance.getEntriesByType("resource") as PerformanceResourceTiming[])
        .filter((entry) => entry.name.includes("_rsc="))
        .map(
          (entry) =>
            `${entry.name.replace(location.origin, "")} start=${Math.round(entry.startTime)} headers=${Math.round(entry.responseStart)} end=${Math.round(entry.responseEnd)} status=${entry.responseStatus} transfer=${entry.transferSize} encoded=${entry.encodedBodySize} decoded=${entry.decodedBodySize}`,
        ),
    );
    lines.push(...timings.map((line) => `TIMING ${line}`));

    // Does a background answer that was reported as cancelled still get used? Following a
    // link should then need no new request for the page behind it, or only one.
    const before = lines.length;
    await page.getByRole("link", { name: "I have forgotten my password" }).click();
    await page.waitForURL("**/forgot-password");
    await page.waitForTimeout(500);
    lines.splice(before, 0, `${at()} --- clicked the forgotten password link ---`);
    lines.push(`${at()} now at ${short(page.url())}`);
  } finally {
    console.log(lines.map((line) => `PROBE ${line}`).join("\n"));
  }
});
