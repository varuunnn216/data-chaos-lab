window.runSpike = async (sources, packageBaseURL) => {
  const start = performance.now();
  const { loadPyodide } = await import("/assets/pyodide.mjs");
  const py = await loadPyodide({
    indexURL: "/assets/",
    ...(packageBaseURL ? { packageBaseUrl: packageBaseURL } : {}),
  });
  await py.loadPackage("pandas", { checkIntegrity: true });
  py.FS.mkdirTree("/lib/chaoslab");
  for (const [name, source] of Object.entries(sources)) {
    py.FS.writeFile(`/lib/chaoslab/${name}.py`, source);
  }
  py.runPython(`
import sys
sys.path.insert(0, "/lib")
from chaoslab.chaos import PRESETS, corrupt
from chaoslab.datasets import SCHEMAS, generate
from chaoslab.scoring import no_op, oracle, score
import json, numpy, pandas
from time import perf_counter
  `);
  const coldStartMs = performance.now() - start;
  const result = JSON.parse(py.runPython(`
schema = SCHEMAS["sensors"]
clean = generate("sensors", 77)
start = perf_counter()
dirty, ledger = corrupt(clean, schema, 77, PRESETS["brutal"])
corrupt_ms = (perf_counter() - start) * 1000
repaired = oracle(dirty, ledger)
start = perf_counter()
oracle_score = score(clean, dirty, repaired, ledger, schema)
score_ms = (perf_counter() - start) * 1000
noop_score = score(clean, dirty, no_op(dirty), ledger, schema)
assert oracle_score["repair_f1"] == 1 and noop_score["repair_f1"] == 0
json.dumps(dict(corruptMs=corrupt_ms, scoreMs=score_ms, cleanRows=len(clean),
                dirtyRows=len(dirty), injectedCells=oracle_score["injected_cells"],
                oracleF1=oracle_score["repair_f1"], noOpF1=noop_score["repair_f1"],
                versions=dict(python=sys.version.split()[0], pandas=pandas.__version__, numpy=numpy.__version__)))
  `));
  return { ...result, coldStartMs, wasmHeapBytes: py._module.HEAPU8.buffer.byteLength,
    chromeJsHeapBytes: performance.memory?.usedJSHeapSize };
};
