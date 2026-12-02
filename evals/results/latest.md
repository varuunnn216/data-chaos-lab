# Data Chaos Lab — Final v1 evaluation. LLM coverage is partial.

> **Status**: **Final v1 evaluation. LLM coverage is partial.** (Free-tier models, one generation per cell; recordings are frozen for v1.) **Fresh frozen seeds**: `2001–2020` (SHA-256 `188c823aa91a18cdd89d98232b2a6784fc9dff99aa6b9249d3a7e894a42c7910`, frozen in commit `a259bde` before any evaluation on these seeds). **No like-for-like comparison between prompt v1 and v2 is possible because models and datasets differ.** Interim seeds `1001–1020` remain archived in [`evals/results/interim.md`](interim.md).

## 1. Setup, Versions & Provenance

- **Execution sandbox**: Headless Chrome Web Worker + Pyodide 0.29.4 (local verified assets, network disabled post-boot, restricted AST namespace)
- **Run timestamp (UTC)**: `2026-11-30T05:52:51.074Z` → `2026-11-30T05:58:52.233Z` (361.2 s elapsed)
- **Runtime versions**: Pyodide `0.29.4`, Python `3.13.2`, pandas `2.3.3`, NumPy `2.2.5`, Chrome `149.0.7827.55`
- **Host hardware**: Apple A18 Pro, 8.0 GiB RAM, peak WASM heap `71.88 MiB`
- **Fresh frozen held-out seeds (20)**: `2001, 2002, 2003, 2004, 2005, 2006, 2007, 2008, 2009, 2010, 2011, 2012, 2013, 2014, 2015, 2016, 2017, 2018, 2019, 2020` (disjoint from dev seeds `23`, `77`, unit-test seed `0`, and interim seeds `1001–1020`)
- **Datasets (3)**: `orders, sensors, catalog` (orders: 1,000 rows; sensors: 2,000 rows; catalog: 600 rows)
- **Chaos presets (3)**: `calm, rough, brutal` → **180 unique cases** (60 per dataset)
- **Total trials executed in sandbox**: **1140**
- **Baseline version**: Fixed `baseline.clean` (idempotency bug diagnosed on dev seeds `23`/`77` and fixed prior to running on `2001–2020`; old baseline results remain in `evals/results/interim.md`).
- **Baseline disclosure**: The rule-based baseline was hand-written by the benchmark author with knowledge of the corruption types it must undo (for example the exact junk characters and mojibake patterns), so it is closer to an upper bound for hand-written rules. The LLM prompts deliberately contain no such hints, so this is not a like-for-like comparison.
- **Generic baseline**: `generic_baseline.clean` (schema-only; added after the main evaluation; not tuned on any seed).

## 2. Recording Coverage Matrix (Model × Dataset × Prompt Version)

Free-tier models, one generation per cell (`devSeed = 23`). Recordings are frozen for v1. **No like-for-like comparison between prompt v1 and v2 is possible because models and datasets differ.**

| Model | Prompt Version | `orders` | `sensors` | `catalog` |
| --- | --- | --- | --- | --- |
| `gemini/gemini-3.1-flash-lite` | `pandas-clean-v1` | `clean` | `clean` | `clean` |
| `groq/openai/gpt-oss-20b` | `pandas-clean-v1` | `clean` | `no recording` | `no recording` |
| `gemini/gemini-3.1-flash-lite` | `pandas-clean-v2` | `failed` | `clean` | `paused_budget` |
| `gemini/gemini-3.6-flash` | `pandas-clean-v2` | `attempted, failed: infrastructure` | `attempted, failed: infrastructure` | `attempted, failed: infrastructure` |
| `groq/openai/gpt-oss-20b` | `pandas-clean-v2` | `paused_budget / failed` | `clean` | `clean` |

### Full Prompt v2 (`pandas-clean-v2`) Recording Manifest Ledger

| Provider | Model | Dataset | Slug | Status | Agent Failures | Infra Failures | Notes |
| --- | --- | --- | --- | --- | ---: | ---: | --- |
| `gemini` | `gemini-3.1-flash-lite` | `catalog` | `65c46599bbb7f37b` | `paused_budget` | 0 | 1 | infra:transport_error |
| `gemini` | `gemini-3.1-flash-lite` | `orders` | `ad8a75ea15e5dd25` | `failed` | 3 | 3 | agent:validation_failed (out=622); infra:provider_unavailable HTTP 503; infra:transport_error; infra:provider_unavailable HTTP 503; agent:validation_failed (out=578); agent:validation_failed (out=653) |
| `gemini` | `gemini-3.1-flash-lite` | `sensors` | `9aba37415b2dd842` | `clean` | 1 | 0 | agent:validation_failed (out=517) |
| `gemini` | `gemini-3.6-flash` | `catalog` | `59be4ac40eeb129a` | `infra_failed` | 0 | 2 | infra:transport_error; infra:provider_unavailable HTTP 503 |
| `gemini` | `gemini-3.6-flash` | `orders` | `643f10b247507278` | `infra_failed` | 0 | 2 | infra:transport_error; infra:transport_error |
| `gemini` | `gemini-3.6-flash` | `sensors` | `7a418a617b1b2b76` | `infra_failed` | 0 | 2 | infra:transport_error; infra:transport_error |
| `groq` | `openai/gpt-oss-20b` | `catalog` | `81a5fba3eee13d56` | `clean` | 1 | 0 | agent:validation_failed (out=738) |
| `groq` | `openai/gpt-oss-20b` | `orders` | `f7794f2982687a81` | `failed` | 3 | 0 | agent:validation_failed (out=2048); agent:validation_failed (out=2048); agent:validation_failed (out=2048) |
| `groq` | `openai/gpt-oss-20b` | `orders` | `ab8a454a394c896c` | `paused_budget` | 0 | 0 | Paused by daily/429 budget guard (0 attempts spent) |
| `groq` | `openai/gpt-oss-20b` | `sensors` | `97a9214b19adbbbe` | `clean` | 1 | 1 | infra:rate_limit HTTP 429; agent:validation_failed (out=780) |

## 3. Core Benchmark Results on Fresh Seeds 2001–2020

Values show **mean (min–max)** across completed (`status == ok`) trials. Agent failures and infrastructure failures are reported separately. Free-tier models, one generation per cell.

| Agent | Trials (Unique Cases) | OK | Agent Failures | Infra Failures | Repair F1 (mean, min–max) | Recovery (mean, min–max) | Collateral Damage (mean, min–max) | Dup Prec / Rec (mean) | Schema Validity (mean) | Valid PKs | Idempotent | Mean Runtime (ms) |
| --- | ---: | ---: | ---: | ---: | --- | --- | --- | --- | ---: | ---: | ---: | ---: |
| `oracle` | 180 (180) | 180 | 0 | 0 | 1.0000 (1.0000–1.0000) | 100.00% (100.00%–100.00%) | 0.00% (0.00%–0.00%) | 100.00% / 100.00% | 100.00% | 180/180 | 180/180 | 45.2 |
| `baseline` | 180 (180) | 180 | 0 | 0 | 0.3464 (0.2798–0.4340) | 28.40% (22.70%–34.85%) | 0.00% (0.00%–0.00%) | 100.00% / 64.30% | 98.51% | 3/180 | 180/180 | 43.6 |
| `generic_baseline` | 180 (180) | 180 | 0 | 0 | 0.2497 (0.1583–0.3250) | 19.37% (11.86%–24.53%) | 0.00% (0.00%–0.00%) | 100.00% / 24.93% | 97.92% | 0/180 | 30/180 | 28.9 |
| `noop` | 180 (180) | 180 | 0 | 0 | 0.0000 (0.0000–0.0000) | 0.00% (0.00%–0.00%) | 0.00% (0.00%–0.00%) | — / 0.00% | 93.66% | 0/180 | 180/180 | 0.3 |
| `gemini/gemini-3.1-flash-lite [pandas-clean-v2, pass 1]` | 60 (60) | 0 | 60 | 0 | — | — | — | — / — | — | — | — | — |
| `groq/openai/gpt-oss-20b [pandas-clean-v2, pass 1]` | 120 (120) | 120 | 0 | 0 | 0.0140 (0.0000–0.0552) | 2.08% (0.00%–9.89%) | 0.03% (0.00%–0.23%) | 100.00% / 12.55% | 89.37% | 0/120 | 104/120 | 6.6 |
| `gemini/gemini-3.6-flash [pandas-clean-v2, pass 1]` | 0 (0) | 0 | 0 | 6 rec | `attempted, failed: infrastructure` | — | — | — / — | — | — | — | — |

### Per-Dataset Breakdown (Core & Prompt v2 Agents, Fresh Seeds 2001–2020)

| Dataset | Agent | Trials | OK | Agent Fail | Repair F1 (mean, min–max) | Recovery (mean, min–max) | Collateral Damage (mean, min–max) | Idempotent |
| --- | --- | ---: | ---: | ---: | --- | --- | --- | ---: |
| `orders` | `oracle` | 60 | 60 | 0 | 1.0000 (1.0000–1.0000) | 100.00% (100.00%–100.00%) | 0.00% (0.00%–0.00%) | 60/60 |
| `orders` | `baseline` | 60 | 60 | 0 | 0.3300 (0.2798–0.3729) | 28.37% (24.35%–33.16%) | 0.00% (0.00%–0.00%) | 60/60 |
| `orders` | `generic_baseline` | 60 | 60 | 0 | 0.2600 (0.2102–0.3250) | 19.97% (15.58%–24.53%) | 0.00% (0.00%–0.00%) | 15/60 |
| `orders` | `noop` | 60 | 60 | 0 | 0.0000 (0.0000–0.0000) | 0.00% (0.00%–0.00%) | 0.00% (0.00%–0.00%) | 60/60 |
| `sensors` | `oracle` | 60 | 60 | 0 | 1.0000 (1.0000–1.0000) | 100.00% (100.00%–100.00%) | 0.00% (0.00%–0.00%) | 60/60 |
| `sensors` | `baseline` | 60 | 60 | 0 | 0.3487 (0.3053–0.3835) | 27.93% (23.99%–30.98%) | 0.00% (0.00%–0.00%) | 60/60 |
| `sensors` | `generic_baseline` | 60 | 60 | 0 | 0.2432 (0.1583–0.2747) | 18.94% (11.86%–21.44%) | 0.00% (0.00%–0.00%) | 2/60 |
| `sensors` | `noop` | 60 | 60 | 0 | 0.0000 (0.0000–0.0000) | 0.00% (0.00%–0.00%) | 0.00% (0.00%–0.00%) | 60/60 |
| `sensors` | `gemini/gemini-3.1-flash-lite [pandas-clean-v2, pass 1]` | 60 | 0 | 60 | — | — | — | 0/0 |
| `sensors` | `groq/openai/gpt-oss-20b [pandas-clean-v2, pass 1]` | 60 | 60 | 0 | 0.0000 (0.0000–0.0000) | 0.00% (0.00%–0.00%) | 0.00% (0.00%–0.00%) | 60/60 |
| `catalog` | `oracle` | 60 | 60 | 0 | 1.0000 (1.0000–1.0000) | 100.00% (100.00%–100.00%) | 0.00% (0.00%–0.00%) | 60/60 |
| `catalog` | `baseline` | 60 | 60 | 0 | 0.3606 (0.2915–0.4340) | 28.90% (22.70%–34.85%) | 0.00% (0.00%–0.00%) | 60/60 |
| `catalog` | `generic_baseline` | 60 | 60 | 0 | 0.2458 (0.1840–0.3000) | 19.22% (13.89%–23.48%) | 0.00% (0.00%–0.00%) | 13/60 |
| `catalog` | `noop` | 60 | 60 | 0 | 0.0000 (0.0000–0.0000) | 0.00% (0.00%–0.00%) | 0.00% (0.00%–0.00%) | 60/60 |
| `catalog` | `groq/openai/gpt-oss-20b [pandas-clean-v2, pass 1]` | 60 | 60 | 0 | 0.0279 (0.0072–0.0552) | 4.16% (2.44%–9.89%) | 0.06% (0.00%–0.23%) | 44/60 |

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

### `generic_baseline` (180 completed trials)

| Corruption Type | Injected Cells | Restored Cells | Recovery Rate | Affected-Row Damage Rate |
| --- | ---: | ---: | ---: | ---: |
| `category_typo` | 21572 | 9699 | 44.96% | 0.00% |
| `date_format` | 21049 | 13664 | 64.92% | 0.00% |
| `exact_duplicate` | 0 | 0 | — (row-level) | 0.00% |
| `invalid` | 15089 | 60 | 0.40% | 0.00% |
| `missing` | 29168 | 3080 | 10.56% | 0.00% |
| `mixed_units` | 50874 | 6410 | 12.60% | 0.00% |
| `near_duplicate` | 0 | 0 | — (row-level) | 0.00% |
| `numeric_outlier` | 18903 | 100 | 0.53% | 0.00% |
| `swap` | 34808 | 84 | 0.24% | 0.00% |
| `text_junk` | 22673 | 7136 | 31.47% | 0.00% |

### `gemini/gemini-3.1-flash-lite [pandas-clean-v2, pass 1]` — No completed trials

### `groq/openai/gpt-oss-20b [pandas-clean-v2, pass 1]` (120 completed trials)

| Corruption Type | Injected Cells | Restored Cells | Recovery Rate | Affected-Row Damage Rate |
| --- | ---: | ---: | ---: | ---: |
| `category_typo` | 15448 | 0 | 0.00% | 0.14% |
| `date_format` | 15178 | 0 | 0.00% | 0.02% |
| `exact_duplicate` | 0 | 0 | — (row-level) | 0.04% |
| `invalid` | 10937 | 0 | 0.00% | 0.02% |
| `missing` | 21110 | 0 | 0.00% | 0.04% |
| `mixed_units` | 36738 | 208 | 0.57% | 0.00% |
| `near_duplicate` | 0 | 0 | — (row-level) | 0.03% |
| `numeric_outlier` | 13654 | 0 | 0.00% | 0.02% |
| `swap` | 25232 | 0 | 0.00% | 0.05% |
| `text_junk` | 16292 | 1203 | 7.38% | 0.07% |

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

## 5. Hall of Shame — Failure Categories & 10 Worst Trials

Excludes `oracle` and `noop`. Categories report exact counts from the frozen recordings and fresh-seed trials.

### Failure Categories (Exact Counts Across Recordings & Fresh-Seed Trials)

| Category | Recordings | Observed Count | Summary |
| --- | ---: | --- | --- |
| **Deprecated pandas API crash** | 1 | 60/60 held-out trials failed | `groq/openai/gpt-oss-20b` (v1, `orders`, `47d2a1b18fea1727`): `Series.between(..., inclusive=True)` raises `ValueError` in pandas 2.3.3. |
| **Timestamp coercion (mixed offsets)** | 1 | 60/60 trials (0/60 idempotent, mean F1 0.0064) | `gemini/gemini-3.1-flash-lite` (v1, `sensors`, `25fba6e3de0eefee`): `pd.to_datetime(..., errors='coerce')` altered mixed-offset timestamps and nullified invalid cells. |
| **Invalid-date crash (`2024-02-31`, `try/except` forbidden)** | 1 | 60/60 held-out trials failed | `gemini/gemini-3.1-flash-lite` (v2, `sensors`, `9aba37415b2dd842`): omitted `errors='coerce'` while `try/except` is disallowed by the AST validator, raising `DateParseError` on `2024-02-31`. |
| **Truncated output (2,048-token ceiling)** | 1 | 3/3 generation attempts failed AST validation | `groq/openai/gpt-oss-20b` (v2, `orders` pass 1, `f7794f2982687a81`): output hit 2,048 tokens on all 3 attempts prior to raising `max_completion_tokens=6000`. |
| **Near-no-op cleaners (valid code, F1 ≈ 0)** | 2 | 120/120 trials OK (mean F1 0.0000 on sensors, 0.0279 on catalog) | `groq/openai/gpt-oss-20b` (v2, `sensors` `97a9214b19adbbbe` and `catalog` `81a5fba3eee13d56`): executed cleanly with near-zero damage (0.00%–0.06%) but repaired very few corrupted cells. |
| **Transport timeouts** | 5 | 7 transport_error attempts across 5 recordings | 3 `gemini-3.6-flash` v2 recordings (5 timeouts + 1 HTTP 503) and 2 `gemini-3.1-flash-lite` v2 recordings (2 timeouts + 2 HTTP 503s). |

### 10 Worst Individual Trials (Excluding `oracle` and `noop`)

| # | Agent | Dataset | Seed | Preset | Status | Repair F1 | Damage | One-Line Cause |
| ---: | --- | --- | ---: | --- | --- | ---: | ---: | --- |
| 1 | `gemini/gemini-3.1-flash-lite [pandas-clean-v2, pass 1]` | `sensors` | 2001 | `brutal` | `failed` | — | — | agent / DateParseError: day is out of range for month: 2024-02-31, at position 3 |
| 2 | `gemini/gemini-3.1-flash-lite [pandas-clean-v2, pass 1]` | `sensors` | 2001 | `calm` | `failed` | — | — | agent / DateParseError: day is out of range for month: 2024-02-31, at position 63 |
| 3 | `gemini/gemini-3.1-flash-lite [pandas-clean-v2, pass 1]` | `sensors` | 2001 | `rough` | `failed` | — | — | agent / DateParseError: day is out of range for month: 2024-02-31, at position 3 |
| 4 | `groq/openai/gpt-oss-20b [pandas-clean-v1, pass 1]` | `orders` | 2001 | `brutal` | `failed` | — | — | agent / ValueError: Inclusive has to be either string of 'both','left', 'right', or 'neither'. |
| 5 | `groq/openai/gpt-oss-20b [pandas-clean-v1, pass 1]` | `orders` | 2001 | `calm` | `failed` | — | — | agent / ValueError: Inclusive has to be either string of 'both','left', 'right', or 'neither'. |
| 6 | `groq/openai/gpt-oss-20b [pandas-clean-v2, pass 1]` | `sensors` | 2001 | `brutal` | `ok` | 0.0000 | 0.00% | Near-no-op cleaner: valid code that left corrupted cells unchanged (F1 0.0000, 0% damage). |
| 7 | `gemini/gemini-3.1-flash-lite [pandas-clean-v1, pass 1]` | `sensors` | 2001 | `calm` | `ok` | 0.0000 | 0.00% | Timestamp coercion: pd.to_datetime(errors='coerce') altered mixed-offset timestamps and nullified invalid cells. |
| 8 | `groq/openai/gpt-oss-20b [pandas-clean-v2, pass 1]` | `sensors` | 2001 | `calm` | `ok` | 0.0000 | 0.00% | Near-no-op cleaner: valid code that left corrupted cells unchanged (F1 0.0000, 0% damage). |
| 9 | `groq/openai/gpt-oss-20b [pandas-clean-v2, pass 1]` | `sensors` | 2001 | `rough` | `ok` | 0.0000 | 0.00% | Near-no-op cleaner: valid code that left corrupted cells unchanged (F1 0.0000, 0% damage). |
| 10 | `gemini/gemini-3.1-flash-lite [pandas-clean-v1, pass 1]` | `sensors` | 2002 | `brutal` | `ok` | 0.0000 | 0.00% | Timestamp coercion: pd.to_datetime(errors='coerce') altered mixed-offset timestamps and nullified invalid cells. |

## 6. Appendix: Prompt v1 (`pandas-clean-v1`) Recordings on Fresh Seeds 2001–2020

All 4 clean Prompt v1 recordings (`devSeed = 23`, pass 1) evaluated on the same fresh seeds `2001–2020`. **No like-for-like comparison between prompt v1 and v2 is possible because models and datasets differ.**

| Agent | Trials (Unique Cases) | OK | Agent Failures | Infra Failures | Repair F1 (mean, min–max) | Recovery (mean, min–max) | Collateral Damage (mean, min–max) | Dup Prec / Rec (mean) | Schema Validity (mean) | Valid PKs | Idempotent | Mean Runtime (ms) |
| --- | ---: | ---: | ---: | ---: | --- | --- | --- | --- | ---: | ---: | ---: | ---: |
| `gemini/gemini-3.1-flash-lite [pandas-clean-v1, pass 1]` | 180 (180) | 180 | 0 | 0 | 0.0895 (0.0000–0.3505) | 7.88% (0.00%–28.29%) | 0.75% (0.00%–12.87%) | 100.00% / 25.79% | 90.85% | 0/180 | 120/180 | 526.4 |
| `groq/openai/gpt-oss-20b [pandas-clean-v1, pass 1]` | 60 (60) | 0 | 60 | 0 | — | — | — | — / — | — | — | — | — |

### Prompt v1 Per-Dataset Breakdown (Fresh Seeds 2001–2020)

| Dataset | Agent | Trials | OK | Agent Fail | Repair F1 (mean, min–max) | Recovery (mean, min–max) | Collateral Damage (mean, min–max) | Idempotent |
| --- | --- | ---: | ---: | ---: | --- | --- | --- | ---: |
| `orders` | `gemini/gemini-3.1-flash-lite [pandas-clean-v1, pass 1]` | 60 | 60 | 0 | 0.2090 (0.1553–0.3505) | 15.59% (11.29%–28.29%) | 0.00% (0.00%–0.00%) | 60/60 |
| `orders` | `groq/openai/gpt-oss-20b [pandas-clean-v1, pass 1]` | 60 | 0 | 60 | — | — | — | 0/0 |
| `sensors` | `gemini/gemini-3.1-flash-lite [pandas-clean-v1, pass 1]` | 60 | 60 | 0 | 0.0064 (0.0000–0.0792) | 0.70% (0.00%–7.41%) | 1.27% (0.00%–12.87%) | 0/60 |
| `catalog` | `gemini/gemini-3.1-flash-lite [pandas-clean-v1, pass 1]` | 60 | 60 | 0 | 0.0532 (0.0126–0.1495) | 7.36% (3.55%–14.24%) | 0.98% (0.00%–10.04%) | 60/60 |

## 7. Limitations, Future Work & Safe-to-Quote Guidance

### Limitations
- **Partial LLM coverage**: Free-tier models, one generation per cell, under strict daily caps (18/day shared). Recordings are frozen for v1.
- **No like-for-like v1 vs. v2 comparison**: Because different models and datasets succeeded or failed under v1 and v2, no like-for-like comparison between prompt v1 and v2 is possible.
- **Synthetic corruptions**: All datasets and corruption recipes are synthetic (`chaoslab`) and do not represent arbitrary production schemas.
- **Generic baseline idempotency (known limitation)**: `generic_baseline` is idempotent in only `30/180` fresh-seed trials (left untuned and unchanged for v1; scheduled for v1.1 fix and re-evaluation on new frozen seeds `3001–3020`).
- **Single-pass variance not measured**: Only one generation per `(model, promptVersion, dataset)` cell was evaluated.

### Future Work (Not Run for v1)
- **`generic_baseline` idempotency fix (v1.1)**: Fix `generic_baseline`'s `30/180` idempotency limitation and re-evaluate it on a **new** fresh seed set `3001–3020` frozen beforehand.
- **`gemini-3.6-flash` timeouts (unconfirmed hypothesis)**: All 3 `gemini-3.6-flash` v2 recordings hit `transport_error` (45 s timeout) or HTTP 503; an unconfirmed hypothesis is that a thinking model requires a longer request timeout.
- **Prompt v3 on fresh seeds `3001–3020`**: A future Prompt v3 with explicit guidance on handling invalid dates without `try/except` exceptions should be evaluated on a **new** fresh seed set `3001–3020` frozen beforehand.
- **Local Ollama adapter**: Kept in `recorder/provider.py` (disabled by default) for higher-RAM machines.

### Numbers Safe to Quote
- **Safe to quote as final v1 fresh-seed results (`2001–2020`, 180 unique cases)**: `oracle`, `noop`, and the idempotency-fixed `baseline` inside Pyodide `0.29.4` / Python `3.13.2` / pandas `2.3.3`.
- **Safe to quote per-dataset with partial-coverage / free-tier / single-pass caveats**:
  - `groq/openai/gpt-oss-20b [pandas-clean-v2, pass 1]` on `sensors` (60 cases) and `catalog` (60 cases).
  - `gemini/gemini-3.1-flash-lite [pandas-clean-v2, pass 1]` on `sensors` (60/60 `DateParseError` agent failures).
  - `gemini/gemini-3.1-flash-lite [pandas-clean-v1, pass 1]` across `orders`, `sensors`, `catalog` (180 cases, appendix).
  - `groq/openai/gpt-oss-20b [pandas-clean-v1, pass 1]` on `orders` (60/60 `ValueError` agent failures, appendix).
- **Do NOT quote**: Cross-dataset averages for partially covered models, or any claim that prompt v2 improved or regressed relative to prompt v1.
