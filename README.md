# Data Chaos Lab

**Live App**: **https://data-chaos-lab.vercel.app** · **Portfolio**: [varun-singh-portfolio.vercel.app](https://varun-singh-portfolio.vercel.app)

An in-browser data-cleaning benchmark: synthetic tables (`orders`, `sensors`, `catalog`) are corrupted with deterministic, ledger-tracked defects, and cleaning agents are scored against the clean truth table on **Cell Repair F1** (headline metric), recovery rate, collateral damage, duplicate precision/recall, schema validity, primary-key validity, and idempotency.

> **Final v1 evaluation. LLM coverage is partial.** Recordings use free-tier models, one generation per cell, and are frozen for v1. **No like-for-like comparison between prompt v1 and v2 is possible because models and datasets differ.**

## Interactive Web App Highlights

- **Home**: Hero replay preview + **"What this shows"** strip computed directly from `evals/results/latest.json` (zero hardcoded numbers), dataset picker, and zero-download static startup.
- **The Lab (`#lab`)**: Virtualized **Changes feed** (status & type filter chips, 48-bucket row density minimap, one-click jump to grid), **Two-pane grid** (sticky ID & headers, `Changed columns only` toggle, both-axes scroll + focus on `Next change` / `N` shortcut, hover & focus tooltips), Precision/Recall/F1 scorecard, and opt-in 5-step live Pyodide execution (`Download → Start Python → Corrupt → Clean → Score`).
- **Leaderboard (`#leaderboard`)**: Frozen `2001–2020` held-out table with F1 min–max whiskers, sortable columns, filter chips (deterministic/LLM, dataset, prompt), expandable row-detail drawers, responsive mobile cards, recovery heatmap with `n/a` legend, and **Hall of Shame** cards featuring real offending code lines from frozen recordings.
- **Break It (`#break`)**: Interactive SVG degradation curves comparing presets, `generic_baseline`, and recorded LLMs, plus progressive live Pyodide sweeps with per-point tooltips.
- **Methodology (`#methodology`)**: Sticky table of contents, collapsible sections, typeset scoring formulas, and a 4-stage evaluation integrity timeline.

## Architecture & Runtime

- **Engine**: [`python/chaoslab/`](python/chaoslab/) runs unchanged under native `pytest` and inside **Pyodide `0.29.4`** (`Python 3.13.2`, `pandas 2.3.3`, `NumPy 2.2.5`).
- **Web App**: [`web/`](web/) — Vite `8.4.0` + React `19.2.0` + TypeScript `6.0.3`, static-first Vercel deployment.
- **Offline Recorder**: [`recorder/`](recorder/) — captures and AST-validates LLM-written `clean(df)` code offline without ever executing it on the host machine. Recorded cleaners execute only inside Pyodide in a headless browser Web Worker with network APIs disabled post-boot and a restricted AST namespace (`chaoslab.validator.load_cleaner`).
- **Vercel Build Note**: [`vercel.json`](vercel.json) runs `python3 web/scripts/prepare_assets.py && npm run build --prefix web`. Both `prepare_assets.py` and `spike/fetch_runtime.py` use Python's standard library only (no `.venv` required on Vercel): they fetch unmodified Pyodide `0.29.4` from jsDelivr, verify SHA-256 against [`spike/runtime-lock.json`](spike/runtime-lock.json), copy `python/chaoslab/*.py` into `web/public/engine/chaoslab/`, and bundle the MPL-2.0 notices (`web/public/notices/Pyodide-LICENSE.txt`, `SOURCES.txt`) into `web/dist/`.

## Gate 1 Verdict: CONDITIONAL GO

Measured in Chrome `158.0.8127.37` on Apple A18 Pro (8 GiB RAM, 4× CPU throttle, 10 Mbps / 80 ms RTT; [`spike/results/local.json`](spike/results/local.json), [`cdn.json`](spike/results/cdn.json)):

| Metric | Threshold (Unchanged) | Local (3 passes) | CDN (3 passes) | Verdict |
| --- | --- | --- | --- | --- |
| Cold start | ≤ 8.0 s | 19.13–19.60 s (mean 19.37 s) | 18.85–19.86 s (mean 19.43 s) | **Miss** (mitigated below) |
| Transfer size | ≤ 20 MiB target (20–40 warn, >40 no-go) | 12.99 MiB | 12.76 MiB | **Pass** |
| Scoring (2,000 rows) | ≤ 1,000 ms | 286–348 ms (mean 310 ms) | 301–406 ms (mean 368 ms) | **Pass** |

**Required mitigations (implemented & measured in [`spike/results/warm-cache.json`](spike/results/warm-cache.json))**:
1. The landing page and leaderboard render precomputed static results with **0 `/runtime/` requests** (verified in headless Chrome).
2. Live Lab execution loads the self-hosted Pyodide runtime only on explicit user opt-in with an honest notice of transfer size (13.0 MiB) and measured throttled cold-start time (~19.4 s).
3. Repeat visits use a versioned service-worker cache (`chaoslab-runtime-v2-0.29.4` in [`web/public/sw.js`](web/public/sw.js)) with a visible reload-to-update banner (`SKIP_WAITING`). Measured warm-cache time-to-first-result (`orders`, seed `241`, `rough`, `baseline`, **0 `/runtime/` network requests**): **4.89 s** unthrottled, **6.65 s** at 4× CPU throttle.
4. **Low-memory & mobile devices**: Live execution requires roughly **72 MiB of WebAssembly memory** (measured peak `71.88 MiB`) plus browser overhead (~56 MiB JS heap). If the runtime cannot start, times out, or runs out of memory on a constrained device, the Lab catches the failure and displays a friendly error notice rather than crashing. All static replays, diffs, and the leaderboard work on any device with zero runtime download.

## Evaluation Integrity Story & Frozen Seeds

1. **Dev-only tuning**: Prompt design and debugging used only development seeds `23` and `77` (never held-out seeds and never the mutation ledger or truth table).
2. **Interim held-out run (`1001–1020`)**: Archived in [`evals/results/interim.md`](evals/results/interim.md) and marked `interim, already seen` in [`evals/held_out_seeds.json`](evals/held_out_seeds.json). It revealed deprecated pandas 1.x syntax, destructive nullification, mixed-offset timestamp coercion, and a non-idempotency bug in the rule-based `baseline` (`88/180` idempotent because deduplication ran before numeric imputation).
3. **Baseline fix**: Diagnosed on dev seeds `23` and `77` and fixed in [`python/chaoslab/baseline.py`](python/chaoslab/baseline.py) by re-deduplicating after unit inference and numeric repair. Old baseline results remain untouched in `evals/results/interim.md`.
4. **Prompt v2 (`pandas-clean-v2`)**: Stored verbatim in [`prompts/pandas-clean-v2.md`](prompts/pandas-clean-v2.md) and displayed on the web Methodology page. Written after observing v1 failures on dev seeds `23` and `77`, with generic pandas 2.3 guidance and no benchmark-specific corruption hints.
5. **Fresh frozen seeds (`2001–2020`)**: Committed in [`evals/held_out_seeds_v2.json`](evals/held_out_seeds_v2.json) (commit `a259bde`, canonical SHA-256 `188c823aa91a18cdd89d98232b2a6784fc9dff99aa6b9249d3a7e894a42c7910`) **before** evaluating the fixed baseline or any Prompt v2 recordings.

## Final v1 evaluation. LLM coverage is partial.

All numbers below are traced directly to [`evals/results/latest.json`](evals/results/latest.json) and rendered in [`evals/results/latest.md`](evals/results/latest.md) (**1,140 trials** across **180 unique fresh cases** = 20 frozen seeds `2001–2020` × 3 datasets × 3 presets; executed inside headless Chrome `149.0.7827.55` + Pyodide `0.29.4`, 0 sandbox infra failures). Free-tier models, one generation per cell; recordings are frozen for v1. **No like-for-like comparison between prompt v1 and v2 is possible because models and datasets differ.**

> **Baseline disclosure**: The rule-based baseline was hand-written by the benchmark author with knowledge of the corruption types it must undo (for example the exact junk characters and mojibake patterns), so it is closer to an upper bound for hand-written rules. The LLM prompts deliberately contain no such hints, so this is not a like-for-like comparison.

### Recording Coverage Matrix (Model × Dataset × Prompt Version)

| Model | Prompt Version | `orders` | `sensors` | `catalog` |
| --- | --- | --- | --- | --- |
| `gemini/gemini-3.1-flash-lite` | `pandas-clean-v1` | `clean` | `clean` | `clean` |
| `groq/openai/gpt-oss-20b` | `pandas-clean-v1` | `clean` | `no recording` | `no recording` |
| `gemini/gemini-3.1-flash-lite` | `pandas-clean-v2` | `failed` | `clean` | `paused_budget` |
| `gemini/gemini-3.6-flash` | `pandas-clean-v2` | `attempted, failed: infrastructure` | `attempted, failed: infrastructure` | `attempted, failed: infrastructure` |
| `groq/openai/gpt-oss-20b` | `pandas-clean-v2` | `failed / paused_budget` | `clean` | `clean` |

### Fresh Held-Out Results (`2001–2020`)

| Agent | Trials (Unique Cases) | OK | Agent Fail | Infra Fail | Repair F1 (mean, min–max) | Recovery | Collateral Damage | Idempotent |
| --- | ---: | ---: | ---: | ---: | --- | --- | --- | ---: |
| `oracle` | 180 (180) | 180 | 0 | 0 | `1.0000 (1.0000–1.0000)` | `100.00%` | `0.00%` | 180/180 |
| `baseline` *(author-written, fixed)* | 180 (180) | 180 | 0 | 0 | `0.3464 (0.2798–0.4340)` | `28.40%` | `0.00%` | 180/180 |
| `generic_baseline` *(schema-only; added after the main evaluation; not tuned on any seed)* | 180 (180) | 180 | 0 | 0 | `0.2497 (0.1583–0.3250)` | `19.37%` | `0.00%` | 30/180 |
| `noop` | 180 (180) | 180 | 0 | 0 | `0.0000 (0.0000–0.0000)` | `0.00%` | `0.00%` | 180/180 |
| `groq/openai/gpt-oss-20b` (`v2`, `sensors`, `catalog`) | 120 (120) | 120 | 0 | 0 | `0.0140 (0.0000–0.0552)` | `2.08%` | `0.03%` | 104/120 |
| `gemini/gemini-3.1-flash-lite` (`v2`, `sensors`) | 60 (60) | 0 | 60 | 0 | — *(`DateParseError` on `2024-02-31`)* | — | — | — |
| `gemini/gemini-3.6-flash` (`v2`) | 0 (0) | 0 | 0 | 6 rec | `attempted, failed: infrastructure` | — | — | — |
| `gemini/gemini-3.1-flash-lite` (`v1`, appendix) | 180 (180) | 180 | 0 | 0 | `0.0895 (0.0000–0.3505)` | `7.88%` | `0.75%` | 120/180 |
| `groq/openai/gpt-oss-20b` (`v1`, appendix, `orders`) | 60 (60) | 0 | 60 | 0 | — *(`ValueError`: pandas 1.x `inclusive=True`)* | — | — | — |

### Hall of Shame — Failure Categories (Exact Counts)

- **Deprecated pandas API crash (1 recording, 60/60 trials failed)**: `groq/openai/gpt-oss-20b` v1 `orders` (`Series.between(..., inclusive=True)` in pandas 2.3.3).
- **Timestamp coercion (1 recording, 0/60 idempotent, mean F1 0.0064)**: `gemini/gemini-3.1-flash-lite` v1 `sensors` (`pd.to_datetime(..., errors='coerce')` on mixed-offset timestamps).
- **Invalid-date crash (`2024-02-31`, 1 recording, 60/60 trials failed)**: `gemini/gemini-3.1-flash-lite` v2 `sensors` (omitted `errors='coerce'` while `try/except` is forbidden by the AST validator).
- **Truncated output (1 recording, 3/3 attempts failed AST)**: `groq/openai/gpt-oss-20b` v2 `orders` pass 1 (truncated at 2,048 tokens before raising `max_completion_tokens=6000`).
- **Near-no-op cleaners (2 recordings, 120/120 trials OK, F1 ≈ 0)**: `groq/openai/gpt-oss-20b` v2 `sensors` (F1 `0.0000`) and `catalog` (mean F1 `0.0279`).
- **Transport timeouts (5 recordings, 7 `transport_error` attempts)**: 3 `gemini-3.6-flash` v2 recordings (5 timeouts + 1 HTTP 503) and 2 `gemini-3.1-flash-lite` v2 recordings (2 timeouts + 2 HTTP 503s).

### Models Used & Quota Sources
- **`gemini-3.1-flash-lite`** (Google Gemini API, Free Tier, billing disabled): Google AI Studio Rate Limit page (`aistudio.google.com/rate-limit`, verified 2026-11-29; 15 RPM; local cap 5 RPD/model, shared cap 18/day).
- **`gemini-3.6-flash`** (Google Gemini API, Free Tier, billing disabled): Google AI Studio Rate Limit page (`aistudio.google.com/rate-limit`, verified 2026-11-29; 5 RPM, 250K TPM, 20 RPD; local cap 8 RPD/model, shared cap 18/day).
- **`openai/gpt-oss-20b`** (Groq API, Free / On-Demand Tier via official `groq==1.7.0` SDK): 8,000 TPM limit observed in HTTP 429 response (2026-11-29; local cap 4 RPD on 2026-11-30 with `--tpm 8000`, `max_completion_tokens=6000`, `reasoning_effort="low"`, shared cap 18/day).

## What This Benchmark Does Not Show

- **Not a general ranking of LLM coding ability**: Only three free-tier models were attempted under strict daily caps, with one generation per cell and partial coverage.
- **Not a prompt v1 vs. v2 ablation**: Different models and datasets succeeded or failed under v1 and v2, so no like-for-like v1-vs-v2 comparison is possible.
- **Not real-world production data**: All tables and corruptions are synthetic (`chaoslab`) with known schemas and fixed unit conversions.
- **Not multi-turn agentic cleaning**: Each cleaner is a single-shot (plus up to 2 AST-syntax repair rounds) pure `clean(df)` function running inside a restricted AST subset without `try/except`, external libraries, or iterative execution feedback.

## Future Work (v1.1 — Not Run for v1)

- **`generic_baseline` idempotency fix (known limitation)**: In v1, `generic_baseline` is idempotent in only `30/180` fresh-seed cases (left untuned and unchanged for v1). Planned for v1.1: fix idempotency and re-evaluate on a **new** frozen seed set `3001–3020`.
- **`gemini-3.6-flash` timeouts (unconfirmed hypothesis)**: All 3 `gemini-3.6-flash` v2 recordings hit 45 s transport timeouts or HTTP 503; an unconfirmed hypothesis is that a thinking model needs a longer request timeout.
- **Prompt v3 on fresh frozen seeds `3001–3020`**: A future Prompt v3 with explicit guidance on handling invalid dates without `try/except` exceptions, evaluated on the same brand-new frozen seed set `3001–3020`.
- **Local Ollama adapter**: Kept in [`recorder/provider.py`](recorder/provider.py) (`DISABLED_PROVIDERS = frozenset({"ollama"})`) for machines with >8 GiB RAM.

## Vercel Deployment Settings (Hobby / Git-Triggered)

Configure the Vercel project using [`vercel.json`](vercel.json) directly (do **not** override commands in the Vercel dashboard):

- **Root Directory**: Repository root (`.` / leave blank)
- **Framework Preset**: `Vite` (declared in `vercel.json`)
- **Install Command**: *No override* — `vercel.json` runs `npm ci --prefix web --legacy-peer-deps --ignore-scripts`
- **Build Command**: *No override* — `vercel.json` runs `python3 web/scripts/prepare_assets.py && npm run build --prefix web`
- **Output Directory**: `web/dist` (declared in `vercel.json`)
- **Node & Python versions**: `vercel.json` does not pin an override; Vercel's default Node (`22.x`/`24.x`, matching CI Node `24.22.3` in `.github/workflows/checks.yml`) and built-in `python3` (stdlib only — zero pip installs required) work out of the box.

## Local Development & Verification

```bash
# Python tests (locked environment)
PYTHONPATH=python .venv/bin/python -m pytest -q

# Web lint, unit tests (37 Vitest tests), build, and E2E
npm run lint --prefix web
npm run test --prefix web
python3 web/scripts/prepare_assets.py && npm run build --prefix web
npm run test:e2e --prefix web
```

## Documentation
- [Architecture & Page-by-Page Guide](docs/ARCHITECTURE.md) — System overview, static vs. live Pyodide execution, and a breakdown of all five views (Home, Lab, Leaderboard, Break It, Methodology).
- [Contributing Guide](CONTRIBUTING.md) — Local setup, test commands, and frozen v1 benchmark rules.
- [Security Policy](SECURITY.md) — Browser WebAssembly sandboxing, CSP headers, and secret hygiene.
- [Changelog](CHANGELOG.md) — v1.0.0 release notes and v1.1 roadmap.

## Licenses & Notices
- **Data Chaos Lab source code**: MIT License — see [`LICENSE`](LICENSE).
- **Pyodide `0.29.4` (unmodified runtime files)**: MPL-2.0 — see [`web/public/notices/Pyodide-LICENSE.txt`](web/public/notices/Pyodide-LICENSE.txt) and [`SOURCES.txt`](web/public/notices/SOURCES.txt).
- **Other dependencies**: Python `3.13.2` (PSF), pandas `2.3.3` & NumPy `2.2.5` (BSD-3-Clause), Groq SDK `1.7.0` (Apache-2.0), Vite `8.4.0` / React `19.2.0` / Vitest `4.1.12` (MIT), TypeScript `6.0.3` / Playwright Core `1.58.2` (Apache-2.0).
