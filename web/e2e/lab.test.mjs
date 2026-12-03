import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const root = fileURLToPath(new URL("../dist-test/", import.meta.url));
const config = JSON.parse(await readFile(new URL("../../vercel.json", import.meta.url), "utf8"));
const headers = Object.fromEntries(config.headers[0].headers.map(({ key, value }) => [key, value]));
const workerHeaders = Object.fromEntries(config.headers.at(-1).headers.map(({ key, value }) => [key, value]));
const mime = {
  ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript",
  ".css": "text/css", ".wasm": "application/wasm", ".json": "application/json",
  ".svg": "image/svg+xml",
};
const server = createServer(async (request, response) => {
  try {
    const path = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
    const file = resolve(root, "." + (path === "/" ? "/index.html" : path));
    if (!file.startsWith(resolve(root) + sep)) return response.writeHead(403).end();
    const content = await readFile(file);
    const isWorker = path.startsWith("/assets/live.worker-");
    response.writeHead(200, {
      ...headers, ...(isWorker ? workerHeaders : {}), "content-type": mime[extname(file)] ?? "application/octet-stream",
    });
    response.end(content);
  } catch {
    response.writeHead(404).end();
  }
});

let browser, base;
before(async () => {
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  base = `http://127.0.0.1:${server.address().port}`;
  const executablePath = process.env.CHROME_PATH ?? (process.platform === "darwin" ?
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : undefined);
  browser = await chromium.launch({ executablePath, chromiumSandbox: true, args: ["--disable-background-networking"] });
});
after(async () => {
  await browser?.close();
  server.close();
});

const lab = "#lab?dataset=orders&seed=77&level=rough&agent=baseline";
const newSeed = "#lab?dataset=orders&seed=241&level=rough&agent=baseline";
const runtimeURL = (request) => new URL(request.url()).pathname.startsWith("/runtime/");
function runtimeRequests(page) {
  const all = [];
  page.on("request", (request) => all.push(request));
  return all;
}

test("static default, diff, mobile layout, share, export, and leaderboard", { timeout: 40_000 }, async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, permissions: ["clipboard-read", "clipboard-write"] });
  try {
    const page = await context.newPage();
    const all = runtimeRequests(page);
    await page.goto(base);
    await page.getByRole("link", { name: "Open the lab" }).click();
    await page.getByRole("heading", { name: "Cell diff" }).waitFor();
    assert.equal(all.filter(runtimeURL).length, 0);
    assert.equal(await page.getByText("Static replay", { exact: true }).count(), 1);
    assert.equal(await page.getByRole("tab", { name: /Changes feed/ }).getAttribute("aria-selected"), "true");
    await page.getByRole("tab", { name: "Two-pane grid" }).click();
    const heading = page.getByRole("table", { name: "Cleaned output" });
    assert.ok(Number(await heading.getAttribute("aria-rowcount")) > 1000);
    assert.ok(await heading.getByRole("row").count() < 30);
    const dirtyPane = page.getByRole("region", { name: "Scrollable corrupted input" });
    await dirtyPane.evaluate((element) => { element.scrollTop = 400; });
    await page.waitForFunction(() => [...document.querySelectorAll(".table-scroll")].every((element) => element.scrollTop === 400));
    await page.getByRole("checkbox", { name: "Changes only" }).check();
    await page.getByRole("checkbox", { name: /Changed columns only/ }).check();
    const viewport = await page.evaluate(() => ({ body: document.documentElement.scrollWidth, viewport: innerWidth }));
    assert.equal(viewport.body, viewport.viewport);
    const [exported] = await Promise.all([
      page.waitForEvent("download"), page.getByRole("button", { name: "Export JSON" }).click(),
    ]);
    assert.equal(exported.suggestedFilename(), "orders-77-rough-baseline.json");
    await page.getByRole("button", { name: "Copy share link" }).click();
    await page.getByText("Link copied.").waitFor();
    const shared = await page.evaluate(() => navigator.clipboard.readText());
    assert.ok(shared.endsWith(lab));
    await page.getByRole("link", { name: "Leaderboard" }).click();
    await page.getByRole("heading", { name: "Hall of Shame" }).waitFor();
    assert.equal(await page.getByRole("heading", { name: "Recovery by corruption" }).count(), 1);
    await page.getByRole("link", { name: "Break It" }).click();
    await page.getByRole("heading", { name: "Repair F1 by intensity" }).waitFor();
    await page.getByRole("link", { name: "Methodology" }).click();
    await page.getByRole("heading", { name: "Runtime and sources" }).waitFor();
    await page.goto(shared);
    await page.getByRole("heading", { name: "Cell diff" }).waitFor();
    assert.equal(await page.getByRole("spinbutton", { name: "Seed" }).inputValue(), "77");
    assert.ok(all.every((request) => request.method() === "GET" && new URL(request.url()).origin === base && request.postData() === null));
  } finally {
    await context.close();
  }
});

test("live baseline on a new seed keeps data local and supports a second run", { timeout: 120_000 }, async () => {
  const page = await browser.newPage();
  try {
    const seen = [];
    await page.context().route("**/*", async (entry) => {
      const request = entry.request();
      seen.push({ url: request.url(), method: request.method(), data: request.postData() });
      await entry.continue();
    });
    await page.goto(base + newSeed);
    const run = page.getByRole("button", { name: "Run live", exact: true });
    await page.getByText("This configuration has no static replay.", { exact: false }).waitFor();
    assert.equal(seen.some(({ url }) => url.includes("/runtime/")), false);
    await run.click();
    await page.getByText("Live result", { exact: true }).waitFor({ timeout: 90_000 });
    assert.ok(seen.some(({ url }) => url.includes("/runtime/")));
    await page.getByRole("heading", { name: "Cell diff" }).waitFor();
    const appRequests = () => seen.filter(({ url }) => !url.endsWith("/favicon.svg") && !url.endsWith("/sw.js"));
    const prior = appRequests().length;
    await page.getByRole("combobox", { name: "Cleaner" }).selectOption("oracle");
    await run.click();
    await page.getByText("Live result", { exact: true }).waitFor();
    assert.equal(appRequests().length, prior);
    assert.ok(seen.every(({ url, method, data }) => method === "GET" && data === null &&
      new URL(url).origin === base && !new URL(url).search));
  } finally {
    await page.close();
  }
});

test("download cancellation leaves the static replay available", { timeout: 40_000 }, async () => {
  const page = await browser.newPage();
  try {
    await page.context().route("**/runtime/**", (route) => route.abort());
    await page.goto(base + lab);
    await page.getByRole("heading", { name: "Cell diff" }).waitFor();
    await page.context().unroute("**/runtime/**");
    let held;
    await page.context().route("**/runtime/**/manifest.json", (route) => { held = route; });
    await page.getByRole("button", { name: "Run live" }).click();
    await page.getByRole("progressbar", { name: "Runtime download" }).waitFor();
    await page.getByRole("button", { name: "Cancel" }).click();
    assert.equal(await page.getByRole("progressbar").count(), 0);
    assert.equal(await page.getByText("Static replay", { exact: true }).count(), 1);
    await held?.abort().catch(() => {});
  } finally { await page.close(); }
});

test("ten-second timeout kills a packaged infinite-loop fixture", { timeout: 120_000 }, async () => {
  const page = await browser.newPage();
  try {
    await page.goto(base + "/?timeout=1" + lab);
    await page.getByRole("button", { name: "Run live" }).click();
    await page.getByText("The live run exceeded 10 seconds and was stopped.").waitFor({ timeout: 100_000 });
    assert.equal(await page.getByRole("button", { name: "Run live" }).isEnabled(), true);
    assert.equal(await page.getByText("Static replay", { exact: true }).count(), 1);
  } finally {
    await page.close();
  }
});

test("a validated packaged fixture replays on a fresh seed with the isolated worker header", { timeout: 120_000 }, async () => {
  const page = await browser.newPage();
  try {
    const received = page.waitForResponse((response) => new URL(response.url()).pathname.startsWith("/assets/live.worker-"));
    await page.goto(base + "/?copy=1" + newSeed);
    await page.getByRole("button", { name: "Run live" }).click();
    const response = await received;
    assert.match(response.headers()["content-security-policy"], /connect-src 'none'/);
    await page.getByText("Live result", { exact: true }).waitFor({ timeout: 90_000 });
    await page.getByText("Cleaner code and plan", { exact: true }).click();
    await page.getByText("return df.drop_duplicates()", { exact: false }).waitFor();
  } finally {
    await page.close();
  }
});

test("Break It scales the selected preset and returns a live curve", { timeout: 120_000 }, async () => {
  const page = await browser.newPage();
  try {
    await page.goto(base + "#break?dataset=catalog&seed=23&level=calm&agent=baseline");
    await page.getByRole("heading", { name: "Repair F1 by intensity" }).waitFor();
    await page.getByRole("button", { name: "Run live sweep" }).click();
    await page.getByText("Live sweep", { exact: true }).waitFor({ timeout: 90_000 });
    assert.equal(await page.getByRole("rowheader", { name: /^(0|25|50|75|100)%$/ }).count(), 5);
  } finally {
    await page.close();
  }
});
