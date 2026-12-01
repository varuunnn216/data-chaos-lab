import { createRequire } from "node:module";
import { createServer } from "node:http";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, extname, resolve } from "node:path";
import os from "node:os";

const root = resolve(new URL("..", import.meta.url).pathname);
const requireFromSpike = createRequire(resolve(root, "spike/package.json"));
const { chromium } = requireFromSpike("playwright-core");

function parseArgs(argv) {
  const opts = {
    seedsFile: "evals/held_out_seeds.json",
    seeds: null,
    out: "evals/results/interim.json",
    label: "INTERIM",
    onlyAgent: null,
    mergeInto: null,
  };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--seeds-file") opts.seedsFile = argv[++i];
    else if (argv[i] === "--seeds") opts.seeds = argv[++i].split(",").map(Number);
    else if (argv[i] === "--out") opts.out = argv[++i];
    else if (argv[i] === "--label") opts.label = argv[++i];
    else if (argv[i] === "--only-agent") opts.onlyAgent = argv[++i];
    else if (argv[i] === "--merge-into") opts.mergeInto = argv[++i];
  }
  return opts;
}

const opts = parseArgs(process.argv.slice(2));
const seeds = opts.seeds ?? JSON.parse(await readFile(resolve(root, opts.seedsFile), "utf8")).seeds;
const datasets = ["orders", "sensors", "catalog"];
const levels = ["calm", "rough", "brutal"];

// Load validated clean recordings from recordings/
const recDir = resolve(root, "recordings");
const recFiles = (await readdir(recDir)).filter((f) => f.endsWith(".json")).sort();
const recordingsByDataset = Object.fromEntries(datasets.map((d) => [d, []]));
const recordedAgents = [];

for (const file of recFiles) {
  const data = JSON.parse(await readFile(resolve(recDir, file), "utf8"));
  if (data.status !== "clean" || !data.code) continue;
  const slug = file.replace(/\.json$/, "");
  const pv = data.promptVersion ?? "pandas-clean-v1";
  const id = `${data.provider}/${data.model} [${pv}, pass ${data.pass}]`;
  recordingsByDataset[data.dataset].push({ id, kind: "recorded", slug, code: data.code });
  recordedAgents.push({
    id,
    slug,
    provider: data.provider,
    model: data.model,
    dataset: data.dataset,
    devSeed: data.devSeed,
    pass: data.pass,
    promptVersion: pv,
    attempts: data.attempts.length,
  });
}

// Stage local Pyodide assets + chaoslab python sources
const assetDir = resolve(root, "spike/assets");
const manifest = JSON.parse(await readFile(resolve(root, "spike/runtime-lock.json"), "utf8"));
const resources = new Map();
const mime = {
  ".wasm": "application/wasm",
  ".mjs": "text/javascript",
  ".js": "text/javascript",
  ".json": "application/json",
  ".html": "text/html",
};

for (const name of Object.keys(manifest)) {
  resources.set("/assets/" + name, await readFile(resolve(assetDir, name)));
}
resources.set("/eval_worker.mjs", await readFile(resolve(root, "evals/eval_worker.mjs")));
resources.set(
  "/",
  Buffer.from(`<!doctype html><title>Chaos Lab Eval</title><script type="module">
let worker = null;
let seq = 0;

function spawnWorker() {
  if (worker) worker.terminate();
  worker = new Worker("/eval_worker.mjs", { type: "module" });
}

function callWorker(message, timeoutMs) {
  return new Promise((resolve, reject) => {
    const id = ++seq;
    const timer = setTimeout(() => {
      worker.terminate();
      worker = null;
      reject(new Error("Worker timeout after " + timeoutMs + "ms"));
    }, timeoutMs);
    const onMsg = (ev) => {
      if (ev.data.id !== id) return;
      clearTimeout(timer);
      worker.removeEventListener("message", onMsg);
      worker.removeEventListener("error", onErr);
      if (ev.data.type === "error") reject(new Error(ev.data.message));
      else resolve(ev.data);
    };
    const onErr = (err) => {
      clearTimeout(timer);
      worker.removeEventListener("message", onMsg);
      worker.removeEventListener("error", onErr);
      worker.terminate();
      worker = null;
      reject(new Error(err.message || "Worker runtime error"));
    };
    worker.addEventListener("message", onMsg);
    worker.addEventListener("error", onErr);
    worker.postMessage({ ...message, id });
  });
}

window.bootEval = async (sources) => {
  spawnWorker();
  const res = await callWorker({ type: "boot", sources }, 60000);
  return res.versions;
};

window.runCase = async (payload, sources) => {
  if (!worker) await window.bootEval(sources);
  return await callWorker({ type: "case", payload }, 30000);
};
</script>`),
);

const pyModules = ["__init__", "datasets", "ledger", "chaos", "scoring", "baseline", "generic_baseline", "validator", "runner"];
const sources = Object.fromEntries(
  await Promise.all(
    pyModules.map(async (name) => [name, await readFile(resolve(root, `python/chaoslab/${name}.py`), "utf8")]),
  ),
);

const server = createServer((req, res) => {
  const path = new URL(req.url, "http://127.0.0.1").pathname;
  const body = resources.get(path);
  if (!body) return res.writeHead(404).end();
  res.writeHead(200, {
    "Content-Type": path === "/" ? "text/html" : (mime[extname(path)] ?? "application/octet-stream"),
    "Content-Security-Policy":
      "default-src 'none'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'; frame-ancestors 'none'",
    "Content-Length": body.length,
  });
  res.end(body);
});

await new Promise((r) => server.listen(0, "127.0.0.1", r));
const baseUrl = `http://127.0.0.1:${server.address().port}`;

let browser;
const allTrials = [];
let versions = null;
let maxWasmHeapBytes = 0;
const startedAt = new Date().toISOString();
const tStart = Date.now();

try {
  browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    chromiumSandbox: true,
    args: ["--disable-background-networking"],
  });
  let context = null;
  let page = null;

  async function freshPage() {
    if (context) {
      try { await context.close(); } catch {}
    }
    context = await browser.newContext();
    page = await context.newPage();
    page.on("pageerror", (err) => console.error("PAGEERROR:", err.message));
    await page.goto(baseUrl);
    await page.waitForFunction(() => Boolean(window.bootEval));
    versions = await page.evaluate((s) => window.bootEval(s), sources);
  }

  await freshPage();
  console.error("Booted Pyodide:", JSON.stringify(versions));

  let completedCases = 0;
  let casesSinceRecycle = 0;
  const totalCases = datasets.length * seeds.length * levels.length;

  for (const dataset of datasets) {
    if (completedCases > 0) {
      await freshPage();
      casesSinceRecycle = 0;
    }
    const baseAgents = opts.onlyAgent
      ? [{ id: opts.onlyAgent, kind: opts.onlyAgent }]
      : [
          { id: "oracle", kind: "oracle" },
          { id: "noop", kind: "noop" },
          { id: "baseline", kind: "baseline" },
          { id: "generic_baseline", kind: "generic_baseline" },
          ...recordingsByDataset[dataset],
        ];
    for (const seed of seeds) {
      for (const level of levels) {
        // Recycle worker every 15 cases on large datasets to stay well within 8 GiB RAM
        if (casesSinceRecycle >= 15) {
          await freshPage();
          casesSinceRecycle = 0;
        }
        try {
          const res = await page.evaluate(
            ({ payload, s }) => window.runCase(payload, s),
            { payload: { dataset, seed, level, agents: baseAgents }, s: sources },
          );
          if (res.wasmHeapBytes > maxWasmHeapBytes) maxWasmHeapBytes = res.wasmHeapBytes;
          allTrials.push(...res.trials);
          casesSinceRecycle += 1;
        } catch (err) {
          // Recover with a fresh page/worker and isolate per-agent
          await freshPage();
          casesSinceRecycle = 0;
          for (const agent of baseAgents) {
            try {
              const res = await page.evaluate(
                ({ payload, s }) => window.runCase(payload, s),
                { payload: { dataset, seed, level, agents: [agent] }, s: sources },
              );
              if (res.wasmHeapBytes > maxWasmHeapBytes) maxWasmHeapBytes = res.wasmHeapBytes;
              allTrials.push(...res.trials);
            } catch (agentErr) {
              const msg = agentErr instanceof Error ? agentErr.message : String(agentErr);
              const isTimeout = msg.includes("timeout");
              allTrials.push({
                agent: agent.id,
                dataset,
                seed,
                level,
                status: "failed",
                failureClass: isTimeout ? "agent" : "infrastructure",
                errorType: isTimeout ? "TimeoutError" : "WorkerError",
                errorMessage: msg.slice(0, 240),
                runtimeMs: null,
                cleanRows: null,
                dirtyRows: null,
                idempotent: null,
                scores: null,
              });
              await freshPage();
            }
          }
        }
        completedCases += 1;
        if (completedCases % 30 === 0 || completedCases === totalCases) {
          console.error(`Progress: ${completedCases}/${totalCases} unique cases (${((Date.now() - tStart) / 1000).toFixed(1)}s)`);
        }
      }
    }
  }
  if (context) await context.close();

  const out = {
    label: opts.label,
    startedAt,
    completedAt: new Date().toISOString(),
    elapsedSeconds: (Date.now() - tStart) / 1000,
    environment: {
      sandbox: "Headless Chrome Web Worker + Pyodide 0.29.4 (local verified assets, network disabled post-boot, restricted AST namespace)",
      chrome: browser.version(),
      pyodide: "0.29.4",
      ...versions,
      cpu: os.cpus()[0].model,
      systemMemoryBytes: os.totalmem(),
      maxWasmHeapBytes,
    },
    seeds,
    datasets,
    levels,
    uniqueCasesTotal: datasets.length * seeds.length * levels.length,
    recordedAgents,
    trials: allTrials,
  };

  if (opts.mergeInto) {
    const targetPath = resolve(root, opts.mergeInto);
    const existing = JSON.parse(await readFile(targetPath, "utf8"));
    const kept = existing.trials.filter((t) => t.agent !== opts.onlyAgent);
    existing.trials = [...kept, ...allTrials];
    await writeFile(targetPath, JSON.stringify(existing, null, 2) + "\n");
    console.log(`Merged ${allTrials.length} trials for ${opts.onlyAgent} into ${opts.mergeInto} (total ${existing.trials.length} trials)`);
  } else {
    const outPath = resolve(root, opts.out);
    await mkdir(dirname(outPath), { recursive: true });
    await writeFile(outPath, JSON.stringify(out, null, 2) + "\n");
    console.log(`Wrote ${opts.out} (${allTrials.length} trials across ${out.uniqueCasesTotal} unique cases)`);
  }
} finally {
  await browser?.close();
  server.close();
}
