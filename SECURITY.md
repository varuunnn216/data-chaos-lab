# Security Policy

## Execution Model & Sandboxing

Data Chaos Lab evaluates data-cleaning functions (including LLM-generated pandas cleaners) **exclusively inside Pyodide WebAssembly** inside a browser Web Worker:

- **No native host execution**: LLM-generated code is never executed with native Python on the host machine or in CI.
- **Static by default**: The landing page, Leaderboard, Hall of Shame, Methodology, and bundled replays render from static precomputed JSON with zero runtime code execution.
- **On-demand WebAssembly runtime**: Live runs download the self-hosted Pyodide 0.29.4 runtime only when the user explicitly clicks *Run live* or *Run live sweep*.
- **Content Security Policy**: Production headers in `vercel.json` enforce strict CSP rules (`wasm-unsafe-eval` scoped to the worker/app needs, no third-party script execution, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`).

## Secret Hygiene

- API keys for optional offline LLM recording live outside the repository (never committed).
- `.env*`, `*.env`, and `recorder/.budget.json` are gitignored and verified by `tests/test_release_hygiene.py`.
- Full git history is scanned with `gitleaks` using `.gitleaks.toml`.

## Reporting a Vulnerability

If you discover a security vulnerability (for example, a sandbox escape, XSS in the diff viewer, or an accidental secret exposure), please report it privately via GitHub Security Advisories on the `varuunnn216/data-chaos-lab` repository rather than opening a public issue.
