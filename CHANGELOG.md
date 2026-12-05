# Changelog

All notable changes to **Data Chaos Lab** are documented in this file.

## [1.0.1] — 2026-12-04

### Added & Improved
- **Live Vercel Production Deployment**: Deployed at `https://data-chaos-lab.vercel.app` with GitHub auto-deploys and strict CSP / HSTS / Referrer-Policy headers.
- **Frontend Upgrade (PR #5)**:
  - Landing **"What this shows"** strip computed directly from `evals/results/latest.json` (zero hardcoded numbers).
  - Lab virtualized **Changes feed** (status/type filter chips + 48-bucket row density minimap) alongside the upgraded **Two-pane grid** (both-axes scroll + focus on `Next change` / `N` shortcut, `Changed columns only` toggle, hover/focus tooltips).
  - Leaderboard F1 min–max whiskers, sortable columns, filter chips + `Reset filters`, expandable row-detail drawers, responsive mobile cards, heatmap `n/a` legend, and **Hall of Shame** cards with real offending code lines from frozen recordings.
  - Break It interactive SVG curves (`generic_baseline` + recorded LLMs), progressive live sweep, axis note, and per-point tooltips.
  - Methodology sticky TOC, collapsible sections, typeset scoring formulas, and 4-stage integrity timeline.
  - 5-step live Pyodide pipeline, dynamic per-route `document.title`, same-origin SVG favicon, and `chaoslab-runtime-v2-0.29.4` service worker cache bump.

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
