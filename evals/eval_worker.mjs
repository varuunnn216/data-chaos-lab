let py = null;

async function boot(sources) {
  const { loadPyodide } = await import("/assets/pyodide.mjs");
  py = await loadPyodide({
    indexURL: "/assets/",
    jsglobals: Object.freeze(Object.create(null)),
    stdout: () => {},
    stderr: () => {},
  });
  await py.loadPackage("pandas", { checkIntegrity: true });

  // Disable all network APIs after loading verified local assets.
  const deny = () => {
    throw new Error("Worker network access is disabled.");
  };
  globalThis.fetch = async () => deny();
  for (const key of ["XMLHttpRequest", "WebSocket", "WebTransport", "EventSource", "importScripts"]) {
    Reflect.set(globalThis, key, deny);
  }

  py.FS.mkdirTree("/lib/chaoslab");
  for (const [name, source] of Object.entries(sources)) {
    py.FS.writeFile(`/lib/chaoslab/${name}.py`, source);
  }
  const versions = JSON.parse(py.runPython(`
import gc, json, sys, numpy, pandas
sys.path.insert(0, "/lib")
from time import perf_counter
from chaoslab import baseline, generic_baseline
from chaoslab.chaos import PRESETS, corrupt
from chaoslab.datasets import SCHEMAS, generate
from chaoslab.scoring import no_op, oracle, score
from chaoslab.validator import UnsafeCode, load_cleaner

_CLEANER_CACHE = {}

def _run_case(payload_json):
    payload = json.loads(payload_json)
    dataset = payload["dataset"]
    seed = payload["seed"]
    level = payload["level"]
    agents = payload["agents"]
    schema = SCHEMAS[dataset]
    clean = generate(dataset, seed)
    dirty, ledger = corrupt(clean, schema, seed, PRESETS[level])
    trials = []
    for spec in agents:
        agent_id = spec["id"]
        kind = spec["kind"]
        try:
            if kind == "oracle":
                fn = lambda frame: oracle(frame, ledger)
            elif kind == "noop":
                fn = no_op
            elif kind == "baseline":
                fn = lambda frame: baseline.clean(frame, dataset)
            elif kind == "generic_baseline":
                fn = lambda frame: generic_baseline.clean(frame, dataset)
            elif kind == "recorded":
                slug = spec["slug"]
                if slug not in _CLEANER_CACHE:
                    _CLEANER_CACHE[slug] = load_cleaner(spec["code"])
                fn = _CLEANER_CACHE[slug]
            else:
                raise ValueError(f"Unknown agent kind: {kind}")

            t0 = perf_counter()
            repaired = fn(dirty.copy())
            runtime_ms = (perf_counter() - t0) * 1000
            if not isinstance(repaired, pandas.DataFrame) or len(repaired) > 3 * len(dirty):
                raise ValueError("Cleaner must return a bounded pandas DataFrame.")
            scored = score(clean, dirty, repaired, ledger, schema)
            scored.pop("cell_statuses", None)
            scored["valid_primary_keys"] = bool(scored["valid_primary_keys"])
            if kind == "oracle":
                idempotent = bool(repaired.equals(oracle(repaired, ())))
            else:
                try:
                    second = fn(repaired.copy())
                    idempotent = bool(isinstance(second, pandas.DataFrame) and repaired.equals(second))
                except Exception:
                    idempotent = False
            trials.append({
                "agent": agent_id,
                "dataset": dataset,
                "seed": seed,
                "level": level,
                "status": "ok",
                "failureClass": None,
                "errorType": None,
                "errorMessage": None,
                "runtimeMs": runtime_ms,
                "cleanRows": len(clean),
                "dirtyRows": len(dirty),
                "idempotent": idempotent,
                "scores": scored,
            })
        except Exception as exc:
            trials.append({
                "agent": agent_id,
                "dataset": dataset,
                "seed": seed,
                "level": level,
                "status": "failed",
                "failureClass": "agent",
                "errorType": type(exc).__name__,
                "errorMessage": str(exc)[:240],
                "runtimeMs": None,
                "cleanRows": len(clean),
                "dirtyRows": len(dirty),
                "idempotent": None,
                "scores": None,
            })
    gc.collect()
    return json.dumps(trials, allow_nan=False)

json.dumps({
    "python": sys.version.split()[0],
    "pandas": pandas.__version__,
    "numpy": numpy.__version__,
})
  `));
  return versions;
}

self.addEventListener("message", async (event) => {
  const { type, id, sources, payload } = event.data;
  try {
    if (type === "boot") {
      const versions = await boot(sources);
      postMessage({ type: "booted", id, versions });
      return;
    }
    if (type === "case") {
      py.globals.set("case_payload_json", JSON.stringify(payload));
      try {
        const raw = py.runPython("_run_case(case_payload_json)");
        const wasmHeapBytes = py._module.HEAPU8.buffer.byteLength;
        if (wasmHeapBytes > 256 * 1024 * 1024) {
          throw new Error("WASM heap exceeded 256 MiB limit.");
        }
        postMessage({ type: "result", id, trials: JSON.parse(raw), wasmHeapBytes });
      } finally {
        py.globals.delete("case_payload_json");
      }
    }
  } catch (error) {
    postMessage({
      type: "error",
      id,
      message: error instanceof Error ? error.message : String(error),
    });
  }
});
