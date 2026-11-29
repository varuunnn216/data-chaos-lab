# Gate 2 local build

Use a Python 3.13 environment and install `requirements-dev.lock` with
`--require-hashes`. Install the frontend lock and build from the repo root.

```sh
npm ci --prefix web --ignore-scripts
python3 web/scripts/prepare_assets.py
npm run build --prefix web
python -m pytest -q
npm run test --prefix web
npm run test:e2e --prefix web
```

The Playwright suite uses installed Chrome on macOS. Set `CHROME_PATH`
to select another Chromium executable. It runs a temporary local static
server and applies the proposed Vercel headers. Its packaged cleaner
fixtures are compiled into a separate test bundle.

The checked-in replay JSON comes from `web/scripts/generate_replays.py`.
Use the locked Python environment to regenerate it after benchmark
changes. Replay timing records the cleaner's measured time on the
generating machine. It does not represent visitor cold-start time.

Vite 8.4.0, React and React DOM 19.2.0, and Vitest 4.1.12 use MIT.
TypeScript 6.0.3 and Playwright Core 1.58.2 use Apache-2.0.
`package-lock.json` pins npm releases and their published integrity hashes.
Pyodide, pandas, NumPy, and their dependencies retain their upstream
notices. The runtime assets and wheel checksums are pinned separately
in `spike/runtime-lock.json`.

The static page and development replays use no Python runtime until a
visitor chooses live execution. The download verifies runtime assets
and transfers them to a worker. Worker responses are configured with
`connect-src 'none'`. The worker loads same-origin Pyodide JavaScript
and supplies its remaining assets from verified memory. Packaged
cleaners have a restricted Python namespace, their run is subject to
a hard worker timeout, and result and WASM heap sizes are checked.
The memory check is a sanity limit after execution.

Offline recorder tests use a mock transport. Make no provider requests
until the model list, usage limits, and recording gate have been approved.
