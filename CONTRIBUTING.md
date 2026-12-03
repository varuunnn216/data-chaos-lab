# Contributing to Data Chaos Lab

Thank you for your interest in contributing to **Data Chaos Lab**!

## Benchmark Integrity (Frozen v1 Artifacts)

The v1 benchmark results are frozen so every reported number remains reproducible and auditable. Pull requests **must not** modify:

- `evals/held_out_seeds_v2.json` (frozen seeds `2001–2020`)
- `python/chaoslab/scoring.py` (v1 Cell Repair F1 scorer)
- `python/chaoslab/generic_baseline.py` (untuned schema-only baseline)
- `prompts/pandas-clean-v2.md` (v2 prompt)
- `recordings/` and `evals/results/latest.json` (v1 evaluation outputs)

Changes to cleaners, prompts, or datasets that affect benchmark scores belong in **v1.1+** and must be evaluated on a **new** set of frozen seeds (e.g., `3001–3020`).

## Local Development Setup

### Prerequisites
- Python 3.13+ (with `.venv` or `uv`)
- Node.js 20+ and `npm`

### Install & Run Tests

```bash
# Python tests & linter
python3 -m venv .venv
.venv/bin/pip install -r requirements-dev.lock
.venv/bin/ruff check python recorder tests
.venv/bin/pytest -q

# Web typecheck, unit tests, and production build
npm ci --prefix web --legacy-peer-deps --ignore-scripts
python3 web/scripts/prepare_assets.py
npm run lint --prefix web
npm run test --prefix web
npm run build --prefix web
```

### Local Preview

```bash
npm run preview --prefix web -- --port 4173
```

## Security & Secret Hygiene

- **Never** execute LLM-generated cleaner code natively on a host machine. All untrusted cleaner execution runs inside the browser-based Pyodide WebAssembly sandbox.
- **Never** commit API keys, `.env*` files, or `recorder/.budget.json`.
- Run `gitleaks` before opening a pull request if you have it installed locally.

## Pull Request Checklist

1. Work on a feature branch off `main`.
2. Keep commits small, focused, and descriptive.
3. Ensure `ruff`, `pytest`, `npm run lint --prefix web`, and `npm run test --prefix web` all pass.
4. Update documentation if you add or change user-facing behavior.
