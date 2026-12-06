# Architecture & Page-by-Page Guide

**Live Deployment**: https://data-chaos-lab.vercel.app

**Data Chaos Lab** is a browser-first data-cleaning benchmark that generates synthetic tabular datasets, injects deterministic, ledger-tracked corruptions, runs cleaners inside a Pyodide WebAssembly sandbox, and scores every cell against the clean reference table.

## System Overview

```text
python/chaoslab/           Synthetic datasets, deterministic corruptors, ledger, baselines, scorer
evals/                     Headless Chrome + Pyodide evaluator & frozen seeds (2001-2020)
recorder/ + recordings/    Offline LLM recording harness and frozen v1 outputs (never run natively)
web/                       React + TypeScript + Vite SPA
  ├── public/replays/      Static precomputed replays and eval-summary.json (zero-download startup)
  ├── public/pyodide/      Self-hosted Pyodide 0.29.4 runtime (downloaded only on "Run live")
  ├── public/sw.js         Versioned service worker for warm-cache repeat visits
  └── src/                 UI pages, diff viewer, Web Worker bridge (useLive.ts), and styles
```

### Static First, Live On Demand
- All five routes load immediately from static JSON (`web/public/replays/`), requiring **zero** Python or WebAssembly download on initial page load.
- Clicking **Run live** (in **Lab**) or **Run live sweep** (in **Break It**) downloads the self-hosted Pyodide 0.29.4 runtime on demand (~13.0 MiB transfer) inside a dedicated Web Worker and caches it via `web/public/sw.js`.
- On low-memory or mobile devices where WebAssembly cannot allocate ~70 MiB, the Lab displays a friendly fallback message while static replays remain fully usable.

---

## Page-by-Page Breakdown

### 1. Home (`#/`)
- **Hero & Preview Card**: Introduces the benchmark ("Clean data. Make a mess. Measure the repair.") with a live-animated cell-grid preview of the default Orders replay (Cell Repair F1, Restored cells, Damaged cells).
- **Quick Actions**: *Open the lab* jumps directly into the workspace; *Chaos Roulette* picks a random precomputed replay configuration using `crypto.getRandomValues`.
- **Dataset Picker**: Three cards (**Orders**, **Patients**, **Sensors**) showing subject, description, and row count; clicking any card opens that dataset in the Lab.
- **Runtime Disclosure**: Explains that live execution is optional and documents the on-demand Pyodide transfer size and caching behavior.

### 2. Lab (`#/lab`)
- **Run Configuration Bar**: Select **Dataset** (Orders, Patients, Sensors), **Seed** (any 32-bit integer), **Chaos level** (Gentle, Rough, Severe, or Custom with per-corruptor sliders), and **Cleaner** (`oracle`, `baseline`, `generic_baseline`, `noop`, or recorded LLM cleaners).
- **Static Replay vs Live Run**: Automatically loads a matching precomputed replay when available; clicking **Run live** executes the full Python chaos + cleaning + scoring pipeline inside the browser's Pyodide Web Worker.
- **Scorecard Tiles**: Displays **Cell Repair F1**, **Precision**, **Recall** (with formula definitions), **Recovery Rate**, **Collateral Damage**, and **Idempotency** (`clean(clean(x)) == clean(x)`).
- **Cell-Level Diff Inspector**: Side-by-side comparison of corrupted input vs cleaned output vs clean reference. Defaults to *Changes only* (with auto-scroll to the first changed cell), includes a **Next change** jump control, widens email/string columns with tooltips, and marks each cell as **Fixed (`✓`)**, **Missed (`!`)**, or **Damage (`×`)**.

### 3. Leaderboard (`#/leaderboard`)
- **Baseline Disclosure Banner**: Explicitly states that the hand-written `baseline` was written with knowledge of the corruption types (author upper bound), that `generic_baseline` is schema-only and untuned (with its known `30/180` idempotency limitation), and that LLM prompts contain no corruption hints.
- **Frozen v1 Held-Out Table (Seeds `2001–2020`)**: Shows every evaluated cleaner with dataset coverage, trials/unique cases, Cell Repair F1, Recovery Rate, Collateral Damage, Idempotency, and distinct status states (including `"attempted, failed: infrastructure"` for Gemini 3.6 Flash and `"no recording"` where coverage is partial).
- **Dev Replay Table**: Clearly labeled *"Replay runs on dev seeds 23 and 77 (18 cases)"* for quick inspection links into the Lab.
- **Hall of Shame**: Real failure categories with counts and one-line causes (deprecated pandas API crash, invalid-date crash, timestamp coercion, truncated output, near-no-op cleaners, transport timeouts), excluding `oracle` and `noop`, with links to replays where available.

### 4. Break It (`#/break`)
- **Preset Comparison**: Compares **Gentle**, **Rough**, and **Severe** chaos presets across datasets to show how each cleaner degrades as corruption intensity rises.
- **Live Intensity Sweep**: Optional **Run live sweep** button runs finer intensity steps inside the Pyodide Web Worker to plot degradation curves directly in the browser.

### 5. Methodology (`#/methodology`)
- **Scoring & Formulas**: Exact definitions for Cell Repair F1, Precision, Recall, Recovery Rate, Collateral Damage, and Idempotency.
- **Baselines & Limits**: Documents the difference between `oracle`, `baseline`, `generic_baseline` (including `30/180` idempotency), `noop`, and free-tier LLM recordings ("What this benchmark does not show").
- **Dataset Schemas & Corruptors**: Lists column types, valid ranges, enums, and the reversible corruption ledger.
- **Licensing & Third-Party Notices**: Links to MIT `LICENSE` and Pyodide MPL-2.0 notices in `web/public/notices/`.
