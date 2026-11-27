# Engine spike

The engine under `python/chaoslab` runs unchanged in native pytest and in
Chrome on Pyodide. The spike executes only the checked-in engine and
baselines. Pyodide runs in the benchmark page so Chrome DevTools Protocol
applies the same throttling to its script, WASM and wheel requests. This
harness does not implement the production worker.

Run with Python 3.13 and the exact packages in `requirements-dev.lock`.

```sh
PYTHONPATH=python .venv/bin/python -m pytest -q
.venv/bin/python spike/fetch_runtime.py
npm ci --prefix spike --ignore-scripts
node spike/benchmark.mjs local
node spike/benchmark.mjs cdn
```

Set `CHROME_PATH` if Chrome is installed elsewhere. The unmodified runtime
files are staged from the [pinned upstream distribution](https://cdn.jsdelivr.net/pyodide/v0.29.4/full/).
The downloader checks the SHA-256 of each staged file against
`runtime-lock.json` and the wheel SHA-256 values against the upstream lock.
Pyodide checks wheel fetches again using Subresource Integrity. In CDN
mode, CSP permits only the exact pinned wheel URLs in addition to the
loopback origin for connections. Script and WASM files remain local.

Pyodide 0.29.4 uses [MPL-2.0](https://github.com/pyodide/pyodide/blob/0.29.4/LICENSE).
The [corresponding source](https://github.com/pyodide/pyodide/tree/0.29.4)
and upstream notices accompany any later runtime distribution. Python
3.13.2 uses the [PSF license](https://docs.python.org/release/3.13.2/license.html).
[pandas 2.3.3](https://github.com/pandas-dev/pandas/blob/v2.3.3/LICENSE)
and [NumPy 2.2.5](https://github.com/numpy/numpy/blob/v2.2.5/LICENSE.txt)
use BSD-3-Clause. The Pyodide exception applies to unmodified Pyodide files.
The benchmark driver is [Playwright 1.58.2](https://github.com/microsoft/playwright/releases/tag/v1.58.2),
Apache-2.0. The native test driver is [pytest 9.2.0](https://github.com/pytest-dev/pytest/releases/tag/9.2.0),
MIT. The web build tool remains a later-gate dependency. Its proposed pin is
[Vite 8.4.0](https://registry.npmjs.org/vite/8.4.0), MIT.

## Cell score

An error opportunity is a net changed truth cell. An exact reversal of a
chain of edits counts as zero opportunities. The ordered ledger still
records the whole chain. A correct repair must change the dirty cell and
match truth, using published date and numeric/unit equivalence. Repair
precision divides correctly restored cells by changed truth cells plus
newly added cells. Repair recall divides them by net corrupted truth cells.
F1 is their harmonic mean. Duplicate removal is scored using separate
precision and recall. The score uses stable row IDs for alignment.

The damage rate divides damaged originally correct cells by the number of
originally correct cells, with added rows counted as damage per schema
cell. Deleted truth rows count as changes in all their schema cells.
The secondary net score is 100 × (recovery rate − damage rate). Recovery
and damage have different denominators. As corruption increases, the
recovery denominator grows and the opportunity for collateral damage
shrinks. F1 makes each erroneous edit reduce precision and each missed
repair reduce recall. With zero corrupted cells and zero edits, repair F1
is 1 by convention.
