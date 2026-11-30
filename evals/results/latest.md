# Data Chaos Lab — v1 evaluation; prompt v2 LLM results pending (Fresh Held-Out Seeds 2001–2020)

> **Status**: **v1 evaluation; prompt v2 LLM results pending** · **Evaluation label**: `FINAL_V1_FRESH_SEEDS_2001_2020` · **Fresh frozen seeds**: `2001–2020` (SHA-256 `188c823aa91a18cdd89d98232b2a6784fc9dff99aa6b9249d3a7e894a42c7910`, frozen in commit `a259bde` before any evaluation on these seeds). Interim seeds `1001–1020` remain archived in [`evals/results/interim.md`](interim.md). All 6 Prompt v2 generations failed under today's caps (4 agent failures, 4 infrastructure failures — see Section 2 for causes); no aggregate is quoted for Prompt v2 until v2 recordings exist.

## 1. Setup, Versions & Provenance

- **Execution sandbox**: Headless Chrome Web Worker + Pyodide 0.29.4 (local verified assets, network disabled post-boot, restricted AST namespace)
- **Run timestamp (UTC)**: `2026-11-29T16:49:31.986Z` → `2026-11-29T17:00:41.075Z` (669.1 s elapsed)
- **Runtime versions**: Pyodide `0.29.4`, Python `3.13.2`, pandas `2.3.3`, NumPy `2.2.5`, Chrome `149.0.7827.55`
- **Host hardware**: Apple A18 Pro, 8.0 GiB RAM, peak WASM heap `71.88 MiB`
- **Fresh frozen held-out seeds (20)**: `2001, 2002, 2003, 2004, 2005, 2006, 2007, 2008, 2009, 2010, 2011, 2012, 2013, 2014, 2015, 2016, 2017, 2018, 2019, 2020` (disjoint from dev seeds `23`, `77`, unit-test seed `0`, and interim seeds `1001–1020`)
- **Datasets (3)**: `orders, sensors, catalog` (orders: 1,000 rows; sensors: 2,000 rows; catalog: 600 rows)
- **Chaos presets (3)**: `calm, rough, brutal` → **180 unique cases** (60 per dataset)
- **Total trials executed in sandbox**: **780**
- **Baseline version**: Fixed `baseline.clean` (idempotency bug diagnosed on dev seeds `23`/`77` and fixed prior to running on `2001–2020`; old baseline results remain in `evals/results/interim.md`).

## 2. Prompt v2 (`pandas-clean-v2`) Recording Ledger (All Generations Kept)

All 6 planned Prompt v2 generations (1 per dataset × 2 providers, `devSeed = 23`, `prompts/pandas-clean-v2.md`) are reported below with agent failures and infrastructure failures separated. No generations were cherry-picked or re-recorded.

| Provider | Model | Dataset | Slug | Status | Agent Failures | Infra Failures | Notes |
| --- | --- | --- | --- | --- | ---: | ---: | --- |
| `gemini` | `gemini-3.1-flash-lite` | `catalog` | `65c46599bbb7f37b` | `paused_budget` | 0 | 0 | Paused by daily/429 budget guard (0 attempts spent) |
| `gemini` | `gemini-3.1-flash-lite` | `orders` | `ad8a75ea15e5dd25` | `infra_failed` | 1 | 3 | agent:validation_failed (out=622); infra:provider_unavailable HTTP 503; infra:transport_error; infra:provider_unavailable HTTP 503 |
| `gemini` | `gemini-3.1-flash-lite` | `sensors` | `9aba37415b2dd842` | `paused_budget` | 0 | 0 | Paused by daily/429 budget guard (0 attempts spent) |
| `groq` | `openai/gpt-oss-20b` | `catalog` | `81a5fba3eee13d56` | `paused_budget` | 0 | 0 | Paused by daily/429 budget guard (0 attempts spent) |
| `groq` | `openai/gpt-oss-20b` | `orders` | `f7794f2982687a81` | `failed` | 3 | 0 | agent:validation_failed (out=2048); agent:validation_failed (out=2048); agent:validation_failed (out=2048) |
| `groq` | `openai/gpt-oss-20b` | `sensors` | `97a9214b19adbbbe` | `infra_failed` | 0 | 1 | infra:rate_limit HTTP 429 |

## 3. Core Benchmark Results on Fresh Seeds 2001–2020

Values show **mean (min–max)** across completed (`status == ok`) trials. Agent failures and infrastructure failures are reported separately.

| Agent | Trials (Unique Cases) | OK | Agent Failures | Infra Failures | Repair F1 (mean, min–max) | Recovery (mean, min–max) | Collateral Damage (mean, min–max) | Dup Prec / Rec (mean) | Schema Validity (mean) | Valid PKs | Idempotent | Mean Runtime (ms) |
| --- | ---: | ---: | ---: | ---: | --- | --- | --- | --- | ---: | ---: | ---: | ---: |
| `oracle` | 180 (180) | 180 | 0 | 0 | 1.0000 (1.0000–1.0000) | 100.00% (100.00%–100.00%) | 0.00% (0.00%–0.00%) | 100.00% / 100.00% | 100.00% | 180/180 | 180/180 | 66.9 |
| `baseline` | 180 (180) | 180 | 0 | 0 | 0.3464 (0.2798–0.4340) | 28.40% (22.70%–34.85%) | 0.00% (0.00%–0.00%) | 100.00% / 64.30% | 98.51% | 3/180 | 180/180 | 61.0 |
| `noop` | 180 (180) | 180 | 0 | 0 | 0.0000 (0.0000–0.0000) | 0.00% (0.00%–0.00%) | 0.00% (0.00%–0.00%) | — / 0.00% | 93.66% | 0/180 | 180/180 | 0.5 |
| `gemini/gemini-3.1-flash-lite [pandas-clean-v2, pass 1]` | 0 (0) | 0 | 1 rec | 3 rec | — | — | — | — / — | — | — | — | — |
| `groq/openai/gpt-oss-20b [pandas-clean-v2, pass 1]` | 0 (0) | 0 | 3 rec | 1 rec | — | — | — | — / — | — | — | — | — |

### Per-Dataset Breakdown (Core Agents, Fresh Seeds 2001–2020)

| Dataset | Agent | Trials | OK | Agent Fail | Repair F1 (mean, min–max) | Recovery (mean, min–max) | Collateral Damage (mean, min–max) | Idempotent |
| --- | --- | ---: | ---: | ---: | --- | --- | --- | ---: |
| `orders` | `oracle` | 60 | 60 | 0 | 1.0000 (1.0000–1.0000) | 100.00% (100.00%–100.00%) | 0.00% (0.00%–0.00%) | 60/60 |
| `orders` | `baseline` | 60 | 60 | 0 | 0.3300 (0.2798–0.3729) | 28.37% (24.35%–33.16%) | 0.00% (0.00%–0.00%) | 60/60 |
| `orders` | `noop` | 60 | 60 | 0 | 0.0000 (0.0000–0.0000) | 0.00% (0.00%–0.00%) | 0.00% (0.00%–0.00%) | 60/60 |
| `sensors` | `oracle` | 60 | 60 | 0 | 1.0000 (1.0000–1.0000) | 100.00% (100.00%–100.00%) | 0.00% (0.00%–0.00%) | 60/60 |
| `sensors` | `baseline` | 60 | 60 | 0 | 0.3487 (0.3053–0.3835) | 27.93% (23.99%–30.98%) | 0.00% (0.00%–0.00%) | 60/60 |
| `sensors` | `noop` | 60 | 60 | 0 | 0.0000 (0.0000–0.0000) | 0.00% (0.00%–0.00%) | 0.00% (0.00%–0.00%) | 60/60 |
| `catalog` | `oracle` | 60 | 60 | 0 | 1.0000 (1.0000–1.0000) | 100.00% (100.00%–100.00%) | 0.00% (0.00%–0.00%) | 60/60 |
| `catalog` | `baseline` | 60 | 60 | 0 | 0.3606 (0.2915–0.4340) | 28.90% (22.70%–34.85%) | 0.00% (0.00%–0.00%) | 60/60 |
| `catalog` | `noop` | 60 | 60 | 0 | 0.0000 (0.0000–0.0000) | 0.00% (0.00%–0.00%) | 0.00% (0.00%–0.00%) | 60/60 |

## 4. Per-Corruption Heatmap Data (Fresh Seeds 2001–2020)

### `baseline` (180 completed trials)

| Corruption Type | Injected Cells | Restored Cells | Recovery Rate | Affected-Row Damage Rate |
| --- | ---: | ---: | ---: | ---: |
| `category_typo` | 21572 | 20060 | 92.99% | 0.00% |
| `date_format` | 21049 | 13664 | 64.92% | 0.00% |
| `exact_duplicate` | 0 | 0 | — (row-level) | 0.00% |
| `invalid` | 15089 | 60 | 0.40% | 0.00% |
| `missing` | 29168 | 2520 | 8.64% | 0.00% |
| `mixed_units` | 50874 | 1257 | 2.47% | 0.00% |
| `near_duplicate` | 0 | 0 | — (row-level) | 0.00% |
| `numeric_outlier` | 18903 | 100 | 0.53% | 0.00% |
| `swap` | 34808 | 0 | 0.00% | 0.00% |
| `text_junk` | 22673 | 21801 | 96.15% | 0.00% |

### `gemini/gemini-3.1-flash-lite [pandas-clean-v1, pass 1]` (180 completed trials)

| Corruption Type | Injected Cells | Restored Cells | Recovery Rate | Affected-Row Damage Rate |
| --- | ---: | ---: | ---: | ---: |
| `category_typo` | 21572 | 1725 | 8.00% | 1.19% |
| `date_format` | 21049 | 1490 | 7.08% | 0.00% |
| `exact_duplicate` | 0 | 0 | — (row-level) | 1.01% |
| `invalid` | 15089 | 0 | 0.00% | 1.17% |
| `missing` | 29168 | 0 | 0.00% | 1.19% |
| `mixed_units` | 50874 | 0 | 0.00% | 1.45% |
| `near_duplicate` | 0 | 0 | — (row-level) | 1.06% |
| `numeric_outlier` | 18903 | 0 | 0.00% | 1.24% |
| `swap` | 34808 | 7798 | 22.40% | 1.36% |
| `text_junk` | 22673 | 561 | 2.47% | 1.17% |

### `groq/openai/gpt-oss-20b [pandas-clean-v1, pass 1]` — No completed trials

## 5. Hall of Shame — 10 Worst Failures (Excluding `noop`)

Ranked by runtime crash first, then lowest Repair F1, then highest Collateral Damage, with one-line root causes.

| # | Agent | Dataset | Seed | Preset | Status | Repair F1 | Damage | One-Line Cause |
| ---: | --- | --- | ---: | --- | --- | ---: | ---: | --- |
| 1 | `groq/openai/gpt-oss-20b [pandas-clean-v1, pass 1]` | `orders` | 2001 | `brutal` | `failed` | — | — | agent / ValueError: Inclusive has to be either string of 'both','left', 'right', or 'neither'. |
| 2 | `groq/openai/gpt-oss-20b [pandas-clean-v1, pass 1]` | `orders` | 2001 | `calm` | `failed` | — | — | agent / ValueError: Inclusive has to be either string of 'both','left', 'right', or 'neither'. |
| 3 | `groq/openai/gpt-oss-20b [pandas-clean-v1, pass 1]` | `orders` | 2001 | `rough` | `failed` | — | — | agent / ValueError: Inclusive has to be either string of 'both','left', 'right', or 'neither'. |
| 4 | `groq/openai/gpt-oss-20b [pandas-clean-v1, pass 1]` | `orders` | 2002 | `brutal` | `failed` | — | — | agent / ValueError: Inclusive has to be either string of 'both','left', 'right', or 'neither'. |
| 5 | `groq/openai/gpt-oss-20b [pandas-clean-v1, pass 1]` | `orders` | 2002 | `calm` | `failed` | — | — | agent / ValueError: Inclusive has to be either string of 'both','left', 'right', or 'neither'. |
| 6 | `gemini/gemini-3.1-flash-lite [pandas-clean-v1, pass 1]` | `sensors` | 2001 | `calm` | `ok` | 0.0000 | 0.00% | Coerced mixed-offset timestamps with pd.to_datetime(errors='coerce') and nullified invalid cells instead of repairing. |
| 7 | `gemini/gemini-3.1-flash-lite [pandas-clean-v1, pass 1]` | `sensors` | 2002 | `brutal` | `ok` | 0.0000 | 0.00% | Coerced mixed-offset timestamps with pd.to_datetime(errors='coerce') and nullified invalid cells instead of repairing. |
| 8 | `gemini/gemini-3.1-flash-lite [pandas-clean-v1, pass 1]` | `sensors` | 2002 | `calm` | `ok` | 0.0000 | 0.00% | Coerced mixed-offset timestamps with pd.to_datetime(errors='coerce') and nullified invalid cells instead of repairing. |
| 9 | `gemini/gemini-3.1-flash-lite [pandas-clean-v1, pass 1]` | `sensors` | 2002 | `rough` | `ok` | 0.0000 | 0.00% | Coerced mixed-offset timestamps with pd.to_datetime(errors='coerce') and nullified invalid cells instead of repairing. |
| 10 | `gemini/gemini-3.1-flash-lite [pandas-clean-v1, pass 1]` | `sensors` | 2003 | `calm` | `ok` | 0.0000 | 0.00% | Coerced mixed-offset timestamps with pd.to_datetime(errors='coerce') and nullified invalid cells instead of repairing. |

## 6. Appendix: Prompt v1 (`pandas-clean-v1`) Recordings on Fresh Seeds 2001–2020

All 4 clean Prompt v1 recordings (`devSeed = 23`, pass 1) evaluated on the same fresh seeds `2001–2020` for transparent comparison.

| Agent | Trials (Unique Cases) | OK | Agent Failures | Infra Failures | Repair F1 (mean, min–max) | Recovery (mean, min–max) | Collateral Damage (mean, min–max) | Dup Prec / Rec (mean) | Schema Validity (mean) | Valid PKs | Idempotent | Mean Runtime (ms) |
| --- | ---: | ---: | ---: | ---: | --- | --- | --- | --- | ---: | ---: | ---: | ---: |
| `gemini/gemini-3.1-flash-lite [pandas-clean-v1, pass 1]` | 180 (180) | 180 | 0 | 0 | 0.0895 (0.0000–0.3505) | 7.88% (0.00%–28.29%) | 0.75% (0.00%–12.87%) | 100.00% / 25.79% | 90.85% | 0/180 | 120/180 | 737.3 |
| `groq/openai/gpt-oss-20b [pandas-clean-v1, pass 1]` | 60 (60) | 0 | 60 | 0 | — | — | — | — / — | — | — | — | — |

### Prompt v1 Per-Dataset Breakdown (Fresh Seeds 2001–2020)

| Dataset | Agent | Trials | OK | Agent Fail | Repair F1 (mean, min–max) | Recovery (mean, min–max) | Collateral Damage (mean, min–max) | Idempotent |
| --- | --- | ---: | ---: | ---: | --- | --- | --- | ---: |
| `orders` | `gemini/gemini-3.1-flash-lite [pandas-clean-v1, pass 1]` | 60 | 60 | 0 | 0.2090 (0.1553–0.3505) | 15.59% (11.29%–28.29%) | 0.00% (0.00%–0.00%) | 60/60 |
| `orders` | `groq/openai/gpt-oss-20b [pandas-clean-v1, pass 1]` | 60 | 0 | 60 | — | — | — | 0/0 |
| `sensors` | `gemini/gemini-3.1-flash-lite [pandas-clean-v1, pass 1]` | 60 | 60 | 0 | 0.0064 (0.0000–0.0792) | 0.70% (0.00%–7.41%) | 1.27% (0.00%–12.87%) | 0/60 |
| `catalog` | `gemini/gemini-3.1-flash-lite [pandas-clean-v1, pass 1]` | 60 | 60 | 0 | 0.0532 (0.0126–0.1495) | 7.36% (3.55%–14.24%) | 0.98% (0.00%–10.04%) | 60/60 |

## 7. Limitations & Safe-to-Quote Guidance

### Limitations
- **Synthetic corruptions**: All datasets and corruption recipes are synthetic (`chaoslab`) and do not represent arbitrary real-world schemas or domain-specific cleaning heuristics.
- **Small number of models & free-tier constraints**: Only two free-tier cloud models (`gemini-3.1-flash-lite`, `groq/openai/gpt-oss-20b`) were recorded under strict daily caps (18/day shared, 5/day Gemini, stop-on-429). Results vary across models, tiers, and API availability.
- **One generation per dataset**: Each `(model, promptVersion, dataset)` has a single pass (`pass 1`, `devSeed = 23`), so generation-to-generation variance is not measured in v1.
- **Prompt v2 recording failures**: None of the 6 Prompt v2 generations produced an executable `clean` recording today — Groq `orders` truncated at 2,048 output tokens on all 3 attempts (`agent` / `validation_failed`), Groq `sensors` hit HTTP 429 on an 8,000 TPM limit (`stopped: ['groq']`), and Gemini `orders` failed AST validation once then hit HTTP 503 (`UNAVAILABLE`, high demand) exhausting the 5/day Gemini cap.
- **Partial Prompt v1 Groq coverage**: `groq/openai/gpt-oss-20b` (`pandas-clean-v1`) covers `orders` only (60 unique cases) and failed 60/60 trials due to deprecated pandas 1.x `inclusive=True`.

### Numbers Safe to Quote
- **Safe to quote as final v1 fresh-seed results (`2001–2020`, 180 unique cases)**: `oracle`, `noop`, and the idempotency-fixed `baseline` inside Pyodide `0.29.4` / Python `3.13.2` / pandas `2.3.3`.
- **Safe to quote with single-pass / free-tier caveats**: `gemini/gemini-3.1-flash-lite [pandas-clean-v1, pass 1]` across all 180 fresh cases (60 per dataset); `groq/openai/gpt-oss-20b [pandas-clean-v1, pass 1]` on `orders` only (60/60 `ValueError` agent failures); and the Prompt v2 recording failure counts (0/6 clean: 4 agent AST failures + 4 infra 503/429/transport errors across 2 providers).
- **Do NOT quote**: Cross-dataset aggregates for `groq/openai/gpt-oss-20b` (only `orders` was recorded in v1) or Prompt v2 held-out repair F1 (no Prompt v2 cleaner passed AST validation under today's caps).
