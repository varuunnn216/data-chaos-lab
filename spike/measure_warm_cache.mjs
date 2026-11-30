import { createRequire } from "node:module";
import { createServer } from "node:http";
import { readFile, writeFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import os from "node:os";

const root = resolve(new URL("..", import.meta.url).pathname);
const dist = resolve(root, "web/dist");
const requireFromSpike = createRequire(resolve(root, "spike/package.json"));
const { chromium } = requireFromSpike("playwright-core");

const vercel = JSON.parse(await readFile(resolve(root, "vercel.json"), "utf8"));
const defaultHeaders = Object.fromEntries(vercel.headers[0].headers.map(({ key, value }) => [key, value]));
const workerHeaders = Object.fromEntries(vercel.headers.at(-1).headers.map(({ key, value }) => [key, value]));
const mime = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".wasm": "application/wasm",
  ".json": "application/json",
  ".txt": "text/plain",
  ".py": "text/plain",
};

let serverRuntimeHits = 0;
const server = createServer(async (req, res) => {
  try {
    const path = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname);
    if (path.startsWith("/runtime/")) serverRuntimeHits += 1;
    const file = resolve(dist, "." + (path === "/" ? "/index.html" : path));
    if (!file.startsWith(dist + sep)) return res.writeHead(403).end();
    const content = await readFile(file);
    const isWorker = path.startsWith("/assets/live.worker-");
    const extra = path === "/sw.js" ? { "Cache-Control": "no-cache" } : {};
    res.writeHead(200, {
      ...defaultHeaders,
      ...(isWorker ? workerHeaders : {}),
      ...extra,
      "Content-Type": mime[extname(file)] ?? "application/octet-stream",
    });
    res.end(content);
  } catch {
    res.writeHead(404).end();
  }
});

await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;

async function measureRun(context, { throttled }) {
  const page = await context.newPage();
  page.on("pageerror", (e) => console.error("PAGEERROR:", e.message));
  page.on("console", (m) => { if (m.type() === "error") console.error("CONSOLE:", m.text()); });
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  if (throttled) {
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 80,
      downloadThroughput: 1_250_000,
      uploadThroughput: 1_250_000,
    });
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  }
  const beforeHits = serverRuntimeHits;
  await page.goto(`${base}/#lab?dataset=orders&seed=241&level=rough&agent=baseline`);
  await page.getByText("This configuration has no static replay.", { exact: false }).waitFor();
  const t0 = Date.now();
  await page.getByRole("button", { name: "Run live", exact: true }).click();
  const outcome = await Promise.race([
    page.getByText("Live result", { exact: true }).waitFor({ timeout: 90_000 }).then(() => "ok"),
    page.locator('[role="alert"]').first().waitFor({ timeout: 90_000 }).then(async () => "alert:" + (await page.locator('[role="alert"]').first().textContent())),
  ]);
  if (outcome !== "ok") throw new Error(`Live run failed (${throttled ? "throttled" : "unthrottled"}): ${outcome}`);
  const timeToFirstResultMs = Date.now() - t0;
  const runtimeServerRequests = serverRuntimeHits - beforeHits;
  const cacheKeys = await page.evaluate(async () => {
    const names = await caches.keys();
    const counts = {};
    for (const n of names) {
      const c = await caches.open(n);
      counts[n] = (await c.keys()).length;
    }
    return counts;
  });
  await page.close();
  return { timeToFirstResultMs, runtimeServerRequests, cacheKeys };
}

let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    chromiumSandbox: true,
    args: ["--disable-background-networking"],
  });

  const context = await browser.newContext();
  // 1. Verify static landing page and leaderboard download ZERO /runtime/ assets
  const staticPage = await context.newPage();
  serverRuntimeHits = 0;
  await staticPage.goto(base);
  await staticPage.getByRole("heading", { name: "Choose a dataset" }).waitFor();
  await staticPage.getByRole("link", { name: "Leaderboard" }).click();
  await staticPage.getByRole("heading", { name: "Agent scores" }).waitFor();
  // Wait for service worker to activate
  await staticPage.evaluate(async () => {
    if ("serviceWorker" in navigator) await navigator.serviceWorker.ready;
  });
  const staticRuntimeRequests = serverRuntimeHits;
  await staticPage.close();

  // 2. Cold visit (unthrottled first to populate SW cache cleanly, and also measure throttled cold vs warm)
  const coldThrottledCtx = await browser.newContext();
  const coldPageInit = await coldThrottledCtx.newPage();
  await coldPageInit.goto(base);
  await coldPageInit.evaluate(async () => {
    if ("serviceWorker" in navigator) await navigator.serviceWorker.ready;
  });
  await coldPageInit.close();
  const coldThrottled = await measureRun(coldThrottledCtx, { throttled: true });
  const warmThrottled = await measureRun(coldThrottledCtx, { throttled: true });
  const warmUnthrottled = await measureRun(coldThrottledCtx, { throttled: false });
  await coldThrottledCtx.close();
  await context.close();

  const report = {
    measuredAt: new Date().toISOString(),
    chrome: browser.version(),
    cpu: os.cpus()[0].model,
    systemMemoryBytes: os.totalmem(),
    staticLandingAndLeaderboardRuntimeRequests: staticRuntimeRequests,
    throttledProfile: { cpuRate: 4, downloadBytesPerSec: 1_250_000, latencyMs: 80 },
    coldThrottled,
    warmThrottled,
    warmUnthrottled,
  };
  await writeFile(resolve(root, "spike/results/warm-cache.json"), JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify(report, null, 2));
} finally {
  await browser?.close();
  server.close();
}
