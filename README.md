# Data Chaos Lab

An in-browser data-cleaning benchmark: synthetic tables (`orders`, `sensors`, `catalog`) are corrupted with deterministic, ledger-tracked defects, and cleaning agents are scored against the clean truth table on **Cell Repair F1** (headline metric), recovery rate, collateral damage, duplicate precision/recall, schema validity, primary-key validity, and idempotency.

> **v1 Scope Note**: This v1 release ships with the verified deterministic baselines (`oracle`, `noop`, and the rule-based `baseline`) plus the recorded free-tier LLM cleaners captured within strict daily caps, rather than waiting for exhaustive multi-pass or paid-tier coverage.

## Architecture & Runtime

- **Engine**: [`python/chaoslab/`](python/chaoslab/) runs unchanged under native `pytest` and inside **Pyodide `0.29.4`** (`Python 3.13.2`, `pandas 2.3.3`, `NumPy 2.2.5`).
- **Web App**: [`web/`](web/) — Vite `8.4.0` + React `19.2.0` + TypeScript `6.0.3`, static-first Vercel deployment.
- **Offline Recorder**: [`recorder/`](recorder/) — captures and AST-validates LLM-written `clean(df)` code offline without ever executing it on the host machine. Recorded cleaners execute only inside Pyodide in a headless browser Web Worker with network APIs disabled post-boot and a restricted AST namespace (`chaoslab.validator.load_cleaner`).
- **Local Ollama Adapter (Future Work)**: [`recorder/provider.py`](recorder/provider.py) includes a loopback-only Ollama adapter (`http://127.0.0.1:11434/v1/chat/completions`), disabled by default (`DISABLED_PROVIDERS = frozenset({"ollama"})`) and skipped for v1 on 8 GiB RAM hardware.

## Gate 1 Verdict: CONDITIONAL GO

Measured in Chrome `158.0.8127.37` on Apple A18 Pro (8 GiB RAM, 4× CPU throttle, 10 Mbps / 80 ms RTT):

| Metric | Threshold (Unchanged) | Local (3 passes) | CDN (3 passes) | Verdict |
| --- | --- | --- | --- | --- |
| Cold start | ≤ 8.0 s | 19.13–19.60 s (mean 19.37 s) | 18.85–19.86 s (mean 19.43 s) | **Miss** (mitigated below) |
| Transfer size | ≤ 20 MiB target (20–40 warn, >40 no-go) | 12.99 MiB | 12.76 MiB | **Pass** |
| Scoring (2,000 rows) | ≤ 1,000 ms | 286–348 ms (mean 310 ms) | 301–406 ms (mean 368 ms) | **Pass** |

**Required mitigations (implemented & measured in [`spike/results/warm-cache.json`](spike/results/warm-cache.json))**:
1. The landing page and leaderboard render precomputed static results with **0 `/runtime/` requests** (verified in headless Chrome).
2. Live Lab execution loads the self-hosted Pyodide runtime only on explicit user opt-in with an honest notice of transfer size (13.0 MiB) and measured throttled cold-start time (~19.4 s).
3. Repeat visits use a versioned service-worker cache (`chaoslab-runtime-v1-0.29.4` in [`web/public/sw.js`](web/public/sw.js)) with a visible reload-to-update banner (`SKIP_WAITING`). Measured warm-cache time-to-first-result (`orders`, seed `241`, `rough`, `baseline`, **0 `/runtime/` network requests**): **4.89 s** unthrottled, **6.65 s** at 4× CPU throttle.
4. **Low-memory & mobile devices**: Live execution requires roughly **72 MiB of WebAssembly memory** (measured peak `71.88 MiB`) plus browser overhead (~56 MiB JS heap). If the runtime cannot start, times out, or runs out of memory on a constrained device, the Lab catches the failure and displays a friendly error notice rather than crashing. All static replays, diffs, and the leaderboard work on any device with zero runtime download.

## Evaluation Integrity Story & Frozen Seeds

1. **Dev-only tuning**: Prompt design and debugging used only development seeds `23` and `77` (never held-out seeds and never the mutation ledger or truth table).
2. **Interim held-out run (`1001–1020`)**: Archived in [`evals/results/interim.md`](evals/results/interim.md) and marked `interim, already seen` in [`evals/held_out_seeds.json`](evals/held_out_seeds.json). It revealed two issues:
   - Prompt v1 (`pandas-clean-v1`) cleaners suffered from deprecated pandas 1.x syntax (`Series.between(..., inclusive=True)` crashing 60/60 `orders` trials on Groq) and destructive nullification / mixed-offset timestamp coercion on Gemini.
   - The rule-based `baseline` was idempotent in only `88/180` cases because signature deduplication ran before unit inference and numeric imputation.
3. **Baseline fix**: Diagnosed on dev seeds `23` and `77` and fixed in [`python/chaoslab/baseline.py`](python/chaoslab/baseline.py) by re-deduplicating after numeric repair. The old baseline results remain untouched in `evals/results/interim.md`.
4. **Prompt v2 (`pandas-clean-v2`)**: Stored verbatim in [`prompts/pandas-clean-v2.md`](prompts/pandas-clean-v2.md) and displayed on the web Methodology page. Written after observing v1 failures on dev seeds `23` and `77`, with generic pandas 2.3 guidance and no benchmark-specific corruption hints.
5. **Fresh frozen seeds (`2001–2020`)**: Committed in [`evals/held_out_seeds_v2.json`](evals/held_out_seeds_v2.json) (commit `a259bde`, canonical SHA-256 `188c823aa91a18cdd89d98232b2a6784fc9dff99aa6b9249d3a7e894a42c7910`) **before** evaluating the fixed baseline or any Prompt v2 recordings.

## Evaluation Status: v1 evaluation; prompt v2 LLM results pending

Full report: [`evals/results/latest.md`](evals/results/latest.md) (180 unique cases = 20 frozen seeds × 3 datasets × 3 presets; executed inside headless Chrome + Pyodide `0.29.4`). All 6 Prompt v2 generations failed under the 2026-11-29 caps (**4 agent failures**: 3 Groq `orders` 2,048-token truncations + 1 Gemini `orders` AST validation failure; **4 infrastructure failures**: 2 Gemini HTTP 503 high-demand errors + 1 Gemini transport error + 1 Groq HTTP 429 on 8,000 TPM). **No aggregate is quoted for Prompt v2** until v2 recordings exist; this table will be refreshed when Prompt v2 recordings complete.

| Agent | Unique Cases | OK | Agent Fail | Infra Fail | Repair F1 (mean, min–max) | Recovery | Collateral Damage | Idempotent |
| --- | ---: | ---: | ---: | ---: | --- | --- | --- | ---: |
| `oracle` | 180 | 180 | 0 | 0 | `1.0000 (1.0000–1.0000)` | `100.00%` | `0.00%` | 180/180 |
| `baseline` (fixed) | 180 | 180 | 0 | 0 | `0.3464 (0.2798–0.4340)` | `28.40%` | `0.00%` | **180/180** |
| `noop` | 180 | 180 | 0 | 0 | `0.0000 (0.0000–0.0000)` | `0.00%` | `0.00%` | 180/180 |
| `gemini/gemini-3.1-flash-lite` (v1, appendix) | 180 | 180 | 0 | 0 | `0.0895 (0.0000–0.3505)` | `7.88%` | `0.75%` | 120/180 |
| `groq/openai/gpt-oss-20b` (v1, appendix, `orders` only) | 60 | 0 | 60 | 0 | — | — | — | — |
| Prompt v2 (`gemini-3.1-flash-lite` & `openai/gpt-oss-20b`) | 0 | 0 | 4 rec | 4 rec | — *(0/6 clean under daily caps)* | — | — | — |

### Models Used & Quota Sources
- **`gemini-3.1-flash-lite`** (Google Gemini API, Free Tier, billing disabled): Project quota verified on Google AI Studio Rate Limit page (`aistudio.google.com/rate-limit`, 2026-11-29; 15 RPM; local cap 5 RPD/model, shared cap 18/day).
- **`openai/gpt-oss-20b`** (Groq API, Free / On-Demand Tier via official `groq==1.7.0` SDK): 8,000 TPM limit observed in HTTP 429 response (2026-11-29; local shared cap 18/day, stop-on-429).

## Local Development & Verification

```bash
# Python tests (locked environment)
PYTHONPATH=python .venv/bin/python -m pytest -q

# Web lint and unit tests (24 Vitest tests)
npm run lint --prefix web
npm run test --prefix web
```

## Licenses & Notices
- Pyodide `0.29.4` (unmodified runtime files): MPL-2.0 — see [`web/public/notices/Pyodide-LICENSE.txt`](web/public/notices/Pyodide-LICENSE.txt) and [`SOURCES.txt`](web/public/notices/SOURCES.txt).
- Python `3.13.2` (PSF), pandas `2.3.3` & NumPy `2.2.5` (BSD-3-Clause), Groq SDK `1.7.0` (Apache-2.0), Vite `8.4.0` / React `19.2.0` / Vitest `4.1.12` (MIT), TypeScript `6.0.3` / Playwright Core `1.58.2` (Apache-2.0).
