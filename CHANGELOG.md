# Changelog

All notable changes to **Data Chaos Lab** are documented in this file.

## [1.0.0] — 2026-12-02

### Added
- **Deterministic Chaos Engine (`python/chaoslab/`)**:
  - Three synthetic datasets with clean reference tables: **Orders**, **Patients**, and **Sensors**.
  - Reversible, ledger-tracked corruptors (nulls, duplicates, casing/whitespace, mixed date formats, unit scaling, junk/mojibake characters, outliers).
  - Exact cell-level scorer computing **Cell Repair F1**, **Precision**, **Recall**, **Recovery Rate**, **Collateral Damage**, and **Idempotency** (`clean(clean(x)) == clean(x)`).
- **Baselines & Frozen Evaluation (`evals/`)**:
  - Frozen held-out seeds `2001–2020` (`evals/held_out_seeds_v2.json`) evaluated inside Pyodide in headless Chrome.
  - Four reference cleaners: `oracle`, `baseline` (hand-written author upper bound, `180/180` idempotent), `generic_baseline` (schema-only untuned baseline, known `30/180` idempotency limitation documented for v1.1), and `noop`.
  - Partial free-tier LLM recordings (`gemini-3.1-flash-lite`, `gemini-3.6-flash`, `groq/openai/gpt-oss-20b`) with full failure & Hall of Shame accounting (1,140 total trials in `evals/results/latest.json`).
- **Interactive Web App (`web/`)**:
  - Five routes: **Home**, **Lab** (interactive diff inspector with Precision/Recall tiles, auto-scroll, and Next Change navigation), **Leaderboard** (frozen v1 held-out results, dev replay table, and Hall of Shame), **Break It** (intensity degradation curve & live sweep), and **Methodology**.
  - Self-hosted Pyodide `0.29.4` Web Worker (`web/public/sw.js` versioned service worker caching, friendly low-memory fallback).
  - MIT `LICENSE` and Pyodide MPL-2.0 third-party notices shipped in `web/public/notices/`.

### Planned for [1.1.0]
- Fix `generic_baseline` idempotency (`30/180`) and evaluate on new frozen seeds `3001–3020`.
- Prompt v3 with explicit guidance for invalid dates without `try/except`, evaluated on `3001–3020`.
- Investigate `gemini-3.6-flash` transport timeouts (longer timeout hypothesis for thinking models).
