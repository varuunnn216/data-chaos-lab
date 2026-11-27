import { chromium } from "playwright-core";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { basename, extname } from "node:path";
import { gzipSync } from "node:zlib";
import os from "node:os";

const mode = process.argv[2] ?? "local";
if (!["local", "cdn"].includes(mode)) throw new Error("Expected local or cdn");
const cdn = "https://cdn.jsdelivr.net/pyodide/v0.29.4/full/";
const resources = new Map();
const assetFolder = new URL("./assets/", import.meta.url);
const manifest = JSON.parse(await readFile(new URL("./runtime-lock.json", import.meta.url)));
const wheelURLs = Object.keys(manifest).filter(name => name.endsWith(".whl")).map(name => cdn + name);
const mime = { ".wasm": "application/wasm", ".mjs": "text/javascript",
  ".js": "text/javascript", ".json": "application/json", ".html": "text/html" };

function add(path, raw) {
  const compress = [".wasm", ".mjs", ".js", ".json"].includes(extname(path));
  resources.set(path, { body: compress ? gzipSync(raw) : raw, compress });
}

for (const name of Object.keys(manifest)) {
  if (mode === "cdn" && name.endsWith(".whl")) continue;
  add("/assets/" + name, await readFile(new URL(name, assetFolder)));
}
add("/runner.mjs", await readFile(new URL("./runner.mjs", import.meta.url)));
add("/", Buffer.from('<!doctype html><title>Engine spike</title><script type="module" src="/runner.mjs"></script>'));
const modules = ["__init__", "datasets", "ledger", "chaos", "scoring"];
const sources = Object.fromEntries(await Promise.all(modules.map(async (name) => [
  name, await readFile(new URL(`../python/chaoslab/${name}.py`, import.meta.url), "utf8"),
])));

const server = createServer((request, response) => {
  const key = new URL(request.url, "http://localhost").pathname;
  const asset = resources.get(key);
  if (!asset) return response.writeHead(404).end();
  const connect = mode === "cdn" ? `'self' ${wheelURLs.join(' ')}` : "'self'";
  response.writeHead(200, {
    "Content-Type": key === "/" ? "text/html" : mime[extname(key)] ?? "application/octet-stream",
    "Content-Security-Policy": `default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src ${connect}; frame-ancestors 'none'`,
    "Content-Length": asset.body.length,
    ...(asset.compress ? { "Content-Encoding": "gzip" } : {}),
  });
  response.end(asset.body);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    chromiumSandbox: true,
    args: ["--disable-background-networking"],
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const passes = [];
  console.error("Chrome launched", browser.version());
  for (let pass = 0; pass < 3; pass++) {
    const context = await browser.newContext();
    try {
      const page = await context.newPage();
      const cdp = await context.newCDPSession(page);
      await cdp.send("Network.enable");
      await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
      await cdp.send("Network.emulateNetworkConditions", {
        offline: false, latency: 80, downloadThroughput: 1_250_000, uploadThroughput: 1_250_000,
      });
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
      const requests = new Map();
      const sizes = {};
      cdp.on("Network.responseReceived", ({ requestId, response }) => {
        if (response.url.includes("/assets/") || response.url.startsWith(cdn))
          requests.set(requestId, basename(new URL(response.url).pathname));
      });
      cdp.on("Network.loadingFinished", ({ requestId, encodedDataLength }) => {
        const name = requests.get(requestId);
        if (name) sizes[name] = (sizes[name] ?? 0) + encodedDataLength;
      });
      console.error("Starting", mode, pass + 1);
      page.on("console", message => console.error(message.text()));
      page.on("requestfailed", request => console.error(request.url(), request.failure()?.errorText));
      page.on("pageerror", (error) => process.stderr.write(error.message + "\n"));
      await page.goto(base);
      await page.waitForFunction(() => Boolean(window.runSpike));
      const result = await page.evaluate(({ sources, packageBaseURL }) =>
        Promise.race([window.runSpike(sources, packageBaseURL),
          new Promise((_, reject) => setTimeout(() => reject(new Error("Spike exceeded 45 seconds")), 45000))]), {
          sources, packageBaseURL: mode === "cdn" ? cdn : undefined,
        });
      const bytes = Object.values(sizes).reduce((sum, size) => sum + size, 0);
      if (Object.keys(sizes).length !== Object.keys(manifest).length) {
        throw new Error(`Incomplete transfer accounting: ${JSON.stringify(sizes)}`);
      }
      passes.push({ ...result, bytes, sizes });
      console.error("Finished", mode, pass + 1, Math.round(result.coldStartMs), bytes);
    } finally {
      await context.close();
    }
  }
  console.log(JSON.stringify({ mode, chrome: browser.version(), cpu: os.cpus()[0].model,
    systemMemoryBytes: os.totalmem(), passes }, null, 2));
} finally {
  await browser?.close();
  server.close();
}
