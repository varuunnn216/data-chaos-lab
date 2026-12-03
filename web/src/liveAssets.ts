export const root = "/runtime/0.29.4/";
const modules = ["__init__", "baseline", "chaos", "datasets", "generic_baseline", "ledger", "runner", "scoring", "validator"];

async function asset(url: string, signal: AbortSignal, progress?: (length: number) => void) {
  const response = await fetch(url, { credentials: "omit", redirect: "error", signal });
  if (!response.ok || !response.body) throw new Error(`Could not load ${url}.`);
  if (!progress) return await response.text();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  const reader = response.body.getReader();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(new Uint8Array(value));
    progress(value.length);
  }
  return new Blob(chunks).arrayBuffer();
}

export type LiveAssets = {
  files: [string, ArrayBuffer][];
  sources: Array<readonly [string, string]>;
};

export async function prepareLiveAssets(signal: AbortSignal, reportProgress: (loaded: number, total: number) => void): Promise<LiveAssets> {
  const manifest = JSON.parse(await asset(root + "manifest.json", signal) as string) as Record<string, { bytes: number; sha256: string }>;
  const entries = Object.entries(manifest);
  const runtimeFiles = new Set(["pyodide.mjs", "pyodide.asm.js", "pyodide.asm.wasm", "python_stdlib.zip", "pyodide-lock.json"]);
  if (entries.length !== 10 || entries.some(([name, meta]) =>
    (!runtimeFiles.has(name) && !/^[A-Za-z0-9_.-]+\.whl$/.test(name)) ||
    !Number.isSafeInteger(meta.bytes) || meta.bytes < 1 || !/^[\da-f]{64}$/.test(meta.sha256))) {
    throw new Error("Runtime manifest is invalid.");
  }
  const total = entries.reduce((sum, [, info]) => sum + info.bytes, 0);
  if (total > 40 * 1024 * 1024) throw new Error("Runtime exceeds its download limit.");
  let loaded = 0;
  let lastReport = -Infinity;
  const report = (length: number) => {
    loaded += length;
    const time = performance.now();
    if (time - lastReport > 100 || loaded === total) {
      lastReport = time;
      reportProgress(loaded, total);
    }
  };
  const files = await Promise.all(entries.map(async ([name, meta]) => {
    const data = await asset(root + name, signal, report) as ArrayBuffer;
    const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", data))]
      .map((byte) => byte.toString(16).padStart(2, "0")).join("");
    if (data.byteLength !== meta.bytes || hash !== meta.sha256) throw new Error("Runtime integrity verification failed.");
    return [new URL(root + name, location.origin).href, data] as [string, ArrayBuffer];
  }));

  const sources = await Promise.all(modules.map(async (name) => [
    name, await asset(`/engine/chaoslab/${name}.py`, signal) as string,
  ] as const));
  return { files, sources };
}
