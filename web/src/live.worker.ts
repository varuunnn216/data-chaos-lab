import type { Config } from "./model";
import { root } from "./liveAssets";
import type { LiveAssets } from "./liveAssets";
const respond = (data: object) => postMessage(data);
type Pyodide = {
  FS: { mkdirTree(path: string): void; writeFile(path: string, source: string): void };
  globals: { set(key: string, value: unknown): void; delete(key: string): void };
  loadPackage(name: string, options: object): Promise<void>;
  runPython(source: string): string;
  _module: { HEAPU8: Uint8Array };
};

async function boot({ files: binaries, sources }: LiveAssets): Promise<Pyodide> {
  const files = new Map(binaries);
  globalThis.fetch = async (resource) => {
    const reference = resource instanceof Request ? resource.url : String(resource);
    const url = new URL(reference, location.origin).href;
    const body = files.get(url);
    if (!body) throw new Error("Worker network access is disabled.");
    const headers = url.endsWith(".wasm") ? { "Content-Type": "application/wasm" } : undefined;
    return new Response(body, { headers });
  };
  const url = root + "pyodide.mjs";
  const { loadPyodide } = await import(/* @vite-ignore */ url);
  const py: Pyodide = await loadPyodide({
    indexURL: new URL(root, location.origin).href,
    jsglobals: Object.freeze(Object.create(null)),
    stdout: () => {},
    stderr: () => {},
  });
  await py.loadPackage("pandas", { checkIntegrity: true });
  files.clear();
  const deny = () => { throw new Error("Worker network access is disabled."); };
  globalThis.fetch = async () => deny();
  for (const key of ["XMLHttpRequest", "WebSocket", "WebTransport", "EventSource", "importScripts"]) {
    Reflect.set(globalThis, key, deny);
  }
  py.FS.mkdirTree("/lib/chaoslab");
  for (const [name, source] of sources) py.FS.writeFile(`/lib/chaoslab/${name}.py`, source);
  py.runPython(`
import sys, json
sys.path.insert(0, "/lib")
from chaoslab.runner import benchmark
from chaoslab.validator import load_cleaner
  `);
  return py;
}

let pending = false;
let session: Promise<Pyodide> | undefined;

self.addEventListener("message", async (event: MessageEvent<{ configs: Config[]; detail: boolean; fixture?: "timeout" | "copy"; assets?: LiveAssets }>) => {
  if (pending) return;
  pending = true;
  try {
    const { configs, detail, fixture, assets } = event.data;
    if (!Array.isArray(configs) || configs.length < 1 || configs.length > 25) throw new Error("Invalid run request.");
    if (!session && !assets) throw new Error("Runtime assets are required.");
    if (!session) respond({ type: "stage", stage: "boot" });
    const py = await (session ??= boot(assets!));
    const results = [];
    for (let index = 0; index < configs.length; index++) {
      respond({ type: "running", index, count: configs.length, stage: "corrupt" });
      py.globals.set("config_json", JSON.stringify(configs[index]));
      py.globals.set("show_detail", detail);
      const testCleaner = import.meta.env.MODE === "test" && fixture;
      if (testCleaner) {
        py.globals.set("fixture_source", fixture === "timeout"
          ? "def clean(df):\n    while True:\n        pass\n    return df"
          : "import pandas as pd\ndef clean(df):\n    return df.drop_duplicates()");
      }
      try {
        respond({ type: "running", index, count: configs.length, stage: "clean" });
        const result = py.runPython(testCleaner
          ? `cfg = json.loads(config_json)
cfg["code"] = fixture_source
json.dumps(benchmark(cfg, cleaner=load_cleaner(fixture_source)), allow_nan=False)`
          : "json.dumps(benchmark(json.loads(config_json), detail=show_detail), allow_nan=False)");
        respond({ type: "running", index, count: configs.length, stage: "score" });
        if (py._module.HEAPU8.buffer.byteLength > 256 * 1024 * 1024 || result.length > 8 * 1024 * 1024) {
          throw new Error("This run exceeded its memory budget.");
        }
        const parsed = JSON.parse(result);
        results.push(parsed);
        respond({ type: "progress", index, count: configs.length, result: parsed });
      } finally {
        py.globals.delete("config_json");
        py.globals.delete("show_detail");
        if (testCleaner) py.globals.delete("fixture_source");
      }
    }
    respond({ type: "done", results });
  } catch (error) {
    const raw = error instanceof Error ? error.message : "";
    const lowMem = /memory|oom|allocation|ArrayBuffer/i.test(raw);
    const message = lowMem
      ? "Not enough browser memory to run Pyodide (~70 MiB WebAssembly heap required). Static replays and the leaderboard remain fully available."
      : error instanceof Error && !raw.includes("Traceback")
        ? raw : "The cleaner could not complete this run.";
    respond({ type: "error", message });
  } finally {
    pending = false;
  }
});
