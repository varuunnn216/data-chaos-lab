# Data Chaos Lab — INTERIM Evaluation Report

> **STATUS: INTERIM** — Partial recording coverage (v1 pass 1 only; `groq/openai/gpt-oss-20b` covers `orders` only, `gemini/gemini-3.1-flash-lite` covers `orders`, `sensors`, and `catalog`). Do not quote incomplete agent comparisons as final v1 results.

## 1. Setup & Versions

- **Execution sandbox**: Headless Chrome Web Worker + Pyodide 0.29.4 (local verified assets, network disabled post-boot, restricted AST namespace)
- **Run timestamp (UTC)**: `2026-11-29T08:09:23.543Z` → `2026-11-29T08:14:20.115Z` (296.6 s elapsed)
- **Runtime versions**: Pyodide `0.29.4`, Python `3.13.2`, pandas `2.3.3`, NumPy `2.2.5`, Chrome `149.0.7827.55`
- **Host hardware**: Apple A18 Pro, 8.0 GiB RAM, peak WASM heap `71.88 MiB`
- **Frozen held-out seeds (20)**: `1001, 1002, 1003, 1004, 1005, 1006, 1007, 1008, 1009, 1010, 1011, 1012, 1013, 1014, 1015, 1016, 1017, 1018, 1019, 1020` (disjoint from dev seeds `23`, `77` and unit-test seed `0`)
- **Datasets (3)**: `orders, sensors, catalog` (orders: 1,000 rows; sensors: 2,000 rows; catalog: 600 rows)
- **Chaos presets (3)**: `calm, rough, brutal` → **180 unique cases** (60 per dataset)
- **Total trials executed**: **780**

### Evaluated Recorded Agents (Pass 1, `devSeed = 23`, `promptVersion = pandas-clean-v1`)

| Agent | Dataset | Recording Slug | Generation Attempts |
| --- | --- | --- | ---: |
| `gemini/gemini-3.1-flash-lite (pass 1)` | `catalog` | `047eac4aebc83f88` | 2 |
| `gemini/gemini-3.1-flash-lite (pass 1)` | `sensors` | `25fba6e3de0eefee` | 1 |
| `gemini/gemini-3.1-flash-lite (pass 1)` | `orders` | `2703c103cbf6cc01` | 2 |
| `groq/openai/gpt-oss-20b (pass 1)` | `orders` | `47d2a1b18fea1727` | 1 |

## 2. Per-Agent Summary (All Evaluated Trials)

Values show **mean (min–max)** across completed (`status == ok`) trials. Agent failures and infrastructure failures are reported separately.

| Agent | Trials (Unique Cases) | OK | Agent Failures | Infra Failures | Repair F1 (mean, min–max) | Recovery (mean, min–max) | Collateral Damage (mean, min–max) | Dup Prec / Rec (mean) | Schema Validity (mean) | Valid PKs | Idempotent | Mean Runtime (ms) |
| --- | ---: | ---: | ---: | ---: | --- | --- | --- | --- | ---: | ---: | ---: | ---: |
| `oracle` | 180 (180) | 180 | 0 | 0 | 1.0000 (1.0000–1.0000) | 100.00% (100.00%–100.00%) | 0.00% (0.00%–0.00%) | 100.00% / 100.00% | 100.00% | 180/180 | 180/180 | 41.8 |
| `baseline` | 180 (180) | 180 | 0 | 0 | 0.3460 (0.2433–0.4310) | 28.40% (21.47%–35.46%) | 0.00% (0.00%–0.00%) | 100.00% / 61.89% | 98.50% | 1/180 | 88/180 | 32.9 |
| `noop` | 180 (180) | 180 | 0 | 0 | 0.0000 (0.0000–0.0000) | 0.00% (0.00%–0.00%) | 0.00% (0.00%–0.00%) | — / 0.00% | 93.65% | 0/180 | 180/180 | 0.4 |
| `gemini/gemini-3.1-flash-lite (pass 1)` | 180 (180) | 180 | 0 | 0 | 0.0908 (0.0000–0.3415) | 8.03% (0.00%–26.50%) | 0.56% (0.00%–12.98%) | 100.00% / 23.79% | 90.96% | 0/180 | 120/180 | 468.2 |
| `groq/openai/gpt-oss-20b (pass 1)` | 60 (60) | 0 | 60 | 0 | — | — | — | — / — | — | — | — | — |

## 3. Per-Dataset Breakdown

| Dataset | Agent | Trials | OK | Agent Fail | Repair F1 (mean, min–max) | Recovery (mean, min–max) | Collateral Damage (mean, min–max) |
| --- | --- | ---: | ---: | ---: | --- | --- | --- |
| `orders` | `oracle` | 60 | 60 | 0 | 1.0000 (1.0000–1.0000) | 100.00% (100.00%–100.00%) | 0.00% (0.00%–0.00%) |
| `orders` | `baseline` | 60 | 60 | 0 | 0.3223 (0.2433–0.3727) | 27.73% (21.47%–31.88%) | 0.00% (0.00%–0.00%) |
| `orders` | `noop` | 60 | 60 | 0 | 0.0000 (0.0000–0.0000) | 0.00% (0.00%–0.00%) | 0.00% (0.00%–0.00%) |
| `orders` | `gemini/gemini-3.1-flash-lite (pass 1)` | 60 | 60 | 0 | 0.2143 (0.1537–0.3415) | 16.01% (11.23%–26.50%) | 0.00% (0.00%–0.00%) |
| `orders` | `groq/openai/gpt-oss-20b (pass 1)` | 60 | 0 | 60 | — | — | — |
| `sensors` | `oracle` | 60 | 60 | 0 | 1.0000 (1.0000–1.0000) | 100.00% (100.00%–100.00%) | 0.00% (0.00%–0.00%) |
| `sensors` | `baseline` | 60 | 60 | 0 | 0.3523 (0.2976–0.3916) | 28.30% (23.12%–31.87%) | 0.00% (0.00%–0.00%) |
| `sensors` | `noop` | 60 | 60 | 0 | 0.0000 (0.0000–0.0000) | 0.00% (0.00%–0.00%) | 0.00% (0.00%–0.00%) |
| `sensors` | `gemini/gemini-3.1-flash-lite (pass 1)` | 60 | 60 | 0 | 0.0055 (0.0000–0.0733) | 0.73% (0.00%–6.93%) | 0.85% (0.00%–12.98%) |
| `catalog` | `oracle` | 60 | 60 | 0 | 1.0000 (1.0000–1.0000) | 100.00% (100.00%–100.00%) | 0.00% (0.00%–0.00%) |
| `catalog` | `baseline` | 60 | 60 | 0 | 0.3633 (0.2727–0.4310) | 29.17% (21.50%–35.46%) | 0.00% (0.00%–0.00%) |
| `catalog` | `noop` | 60 | 60 | 0 | 0.0000 (0.0000–0.0000) | 0.00% (0.00%–0.00%) | 0.00% (0.00%–0.00%) |
| `catalog` | `gemini/gemini-3.1-flash-lite (pass 1)` | 60 | 60 | 0 | 0.0527 (0.0077–0.1484) | 7.35% (2.34%–16.31%) | 0.82% (0.00%–10.15%) |

## 4. Per-Corruption-Type Results (Pooled Across OK Trials)

Shows pooled cell recovery (`restored / injected`) and affected-row collateral damage (`damaged_in_affected_rows / correct_in_affected_rows`) for each non-trivial agent with completed trials.

### `baseline` (180 completed trials)

| Corruption Type | Injected Cells | Restored Cells | Recovery Rate | Affected-Row Damage Rate |
| --- | ---: | ---: | ---: | ---: |
| `category_typo` | 21517 | 20029 | 93.08% | 0.00% |
| `date_format` | 20959 | 13651 | 65.13% | 0.00% |
| `exact_duplicate` | 0 | 0 | — (row-level) | 0.00% |
| `invalid` | 15309 | 68 | 0.44% | 0.00% |
| `missing` | 29638 | 2514 | 8.48% | 0.00% |
| `mixed_units` | 49804 | 1097 | 2.20% | 0.00% |
| `near_duplicate` | 0 | 0 | — (row-level) | 0.00% |
| `numeric_outlier` | 18811 | 119 | 0.63% | 0.00% |
| `swap` | 34844 | 0 | 0.00% | 0.00% |
| `text_junk` | 22997 | 22037 | 95.83% | 0.00% |

### `gemini/gemini-3.1-flash-lite (pass 1)` (180 completed trials)

| Corruption Type | Injected Cells | Restored Cells | Recovery Rate | Affected-Row Damage Rate |
| --- | ---: | ---: | ---: | ---: |
| `category_typo` | 21517 | 1655 | 7.69% | 0.77% |
| `date_format` | 20959 | 1371 | 6.54% | 0.00% |
| `exact_duplicate` | 0 | 0 | — (row-level) | 0.65% |
| `invalid` | 15309 | 0 | 0.00% | 0.76% |
| `missing` | 29638 | 0 | 0.00% | 0.74% |
| `mixed_units` | 49804 | 0 | 0.00% | 0.91% |
| `near_duplicate` | 0 | 0 | — (row-level) | 0.68% |
| `numeric_outlier` | 18811 | 0 | 0.00% | 0.83% |
| `swap` | 34844 | 7932 | 22.76% | 0.89% |
| `text_junk` | 22997 | 567 | 2.47% | 0.83% |

### `groq/openai/gpt-oss-20b (pass 1)` — No completed trials (0/60 OK)

## 5. Failure Analysis — 10 Worst Cases (Excluding `noop`)

Ranked by runtime failure first (agent/infra crash), then lowest Repair F1, then highest Collateral Damage.

### Repeated Runtime Failure Signatures

- **`groq/openai/gpt-oss-20b (pass 1)` on `orders`**: 60 trials failed (`agent` / `ValueError`): `Inclusive has to be either string of 'both','left', 'right', or 'neither'.`

### 10 Worst Individual Trials

| # | Agent | Dataset | Seed | Preset | Status | Repair F1 | Recovery | Collateral Damage | Error / Diagnostic |
| ---: | --- | --- | ---: | --- | --- | ---: | ---: | ---: | --- |
| 1 | `groq/openai/gpt-oss-20b (pass 1)` | `orders` | 1001 | `brutal` | `failed` | — | — | — | `agent` / `ValueError`: `Inclusive has to be either string of 'both','left', 'right', or 'neither'.` |
| 2 | `groq/openai/gpt-oss-20b (pass 1)` | `orders` | 1001 | `calm` | `failed` | — | — | — | `agent` / `ValueError`: `Inclusive has to be either string of 'both','left', 'right', or 'neither'.` |
| 3 | `groq/openai/gpt-oss-20b (pass 1)` | `orders` | 1001 | `rough` | `failed` | — | — | — | `agent` / `ValueError`: `Inclusive has to be either string of 'both','left', 'right', or 'neither'.` |
| 4 | `groq/openai/gpt-oss-20b (pass 1)` | `orders` | 1002 | `brutal` | `failed` | — | — | — | `agent` / `ValueError`: `Inclusive has to be either string of 'both','left', 'right', or 'neither'.` |
| 5 | `groq/openai/gpt-oss-20b (pass 1)` | `orders` | 1002 | `calm` | `failed` | — | — | — | `agent` / `ValueError`: `Inclusive has to be either string of 'both','left', 'right', or 'neither'.` |
| 6 | `groq/openai/gpt-oss-20b (pass 1)` | `orders` | 1002 | `rough` | `failed` | — | — | — | `agent` / `ValueError`: `Inclusive has to be either string of 'both','left', 'right', or 'neither'.` |
| 7 | `groq/openai/gpt-oss-20b (pass 1)` | `orders` | 1003 | `brutal` | `failed` | — | — | — | `agent` / `ValueError`: `Inclusive has to be either string of 'both','left', 'right', or 'neither'.` |
| 8 | `groq/openai/gpt-oss-20b (pass 1)` | `orders` | 1003 | `calm` | `failed` | — | — | — | `agent` / `ValueError`: `Inclusive has to be either string of 'both','left', 'right', or 'neither'.` |
| 9 | `groq/openai/gpt-oss-20b (pass 1)` | `orders` | 1003 | `rough` | `failed` | — | — | — | `agent` / `ValueError`: `Inclusive has to be either string of 'both','left', 'right', or 'neither'.` |
| 10 | `groq/openai/gpt-oss-20b (pass 1)` | `orders` | 1004 | `brutal` | `failed` | — | — | — | `agent` / `ValueError`: `Inclusive has to be either string of 'both','left', 'right', or 'neither'.` |

### 10 Worst Completed (`ok`) Trials (Excluding Runtime Crashes & `noop`)

| # | Agent | Dataset | Seed | Preset | Repair F1 | Recovery | Collateral Damage | Schema Validity | Idempotent |
| ---: | --- | --- | ---: | --- | ---: | ---: | ---: | ---: | --- |
| 1 | `gemini/gemini-3.1-flash-lite (pass 1)` | `sensors` | 1001 | `brutal` | 0.0000 | 0.00% | 0.00% | 85.69% | False |
| 2 | `gemini/gemini-3.1-flash-lite (pass 1)` | `sensors` | 1001 | `calm` | 0.0000 | 0.00% | 0.00% | 98.14% | False |
| 3 | `gemini/gemini-3.1-flash-lite (pass 1)` | `sensors` | 1001 | `rough` | 0.0000 | 0.00% | 0.00% | 93.67% | False |
| 4 | `gemini/gemini-3.1-flash-lite (pass 1)` | `sensors` | 1002 | `brutal` | 0.0000 | 0.00% | 0.00% | 85.74% | False |
| 5 | `gemini/gemini-3.1-flash-lite (pass 1)` | `sensors` | 1002 | `calm` | 0.0000 | 0.00% | 0.00% | 98.36% | False |
| 6 | `gemini/gemini-3.1-flash-lite (pass 1)` | `sensors` | 1002 | `rough` | 0.0000 | 0.00% | 0.00% | 93.91% | False |
| 7 | `gemini/gemini-3.1-flash-lite (pass 1)` | `sensors` | 1003 | `brutal` | 0.0000 | 0.00% | 0.00% | 85.60% | False |
| 8 | `gemini/gemini-3.1-flash-lite (pass 1)` | `sensors` | 1003 | `calm` | 0.0000 | 0.00% | 0.00% | 98.13% | False |
| 9 | `gemini/gemini-3.1-flash-lite (pass 1)` | `sensors` | 1003 | `rough` | 0.0000 | 0.00% | 0.00% | 93.92% | False |
| 10 | `gemini/gemini-3.1-flash-lite (pass 1)` | `sensors` | 1004 | `brutal` | 0.0000 | 0.00% | 0.00% | 85.09% | False |

## 6. Limitations & Safe-to-Quote Guidance

### Limitations
- **INTERIM / single-pass coverage**: Recorded LLM cleaners reflect **pass 1 only** generated from a single dev seed (`devSeed = 23`, `rough` preset, 6-row sample).
- **Partial Groq coverage**: `groq/openai/gpt-oss-20b` currently has only `orders` pass 1 recorded (60 unique cases); `sensors` and `catalog` are not yet recorded.
- **No multi-pass variance**: Only one generated program per `(model, dataset)` is evaluated here; variance across generation passes is not yet measured.
- **Synthetic benchmark**: All tables and corruptions are generated by `chaoslab` and represent controlled data-cleaning patterns rather than arbitrary production schemas.

### Numbers Safe to Quote (with INTERIM / Single-Pass Caveat)
- **Deterministic baselines (`oracle`, `noop`, `baseline`)**: Safe to quote across all **180 unique held-out cases** (20 frozen seeds × 3 datasets × 3 presets) inside Pyodide 0.29.4 / Python 3.13.2 / pandas 2.3.3.
- **`gemini/gemini-3.1-flash-lite` (pass 1)**: Safe to quote as **INTERIM single-pass** results across all **180 unique held-out cases** (60 per dataset), with the caveat that only pass 1 (`devSeed = 23`) was evaluated.
- **`groq/openai/gpt-oss-20b` (pass 1)**: Safe to quote **only for `orders` (60 unique held-out cases)** as an **INTERIM single-pass** result — do **not** quote cross-dataset aggregates for Groq.
