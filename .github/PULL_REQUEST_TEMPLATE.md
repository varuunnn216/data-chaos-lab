## Summary
Briefly describe what this pull request changes and why.

## Checklist
- [ ] Frozen v1 artifacts (`evals/held_out_seeds_v2.json`, `python/chaoslab/scoring.py`, `python/chaoslab/generic_baseline.py`, `prompts/pandas-clean-v2.md`, `recordings/`, `evals/results/latest.json`) are untouched.
- [ ] Python checks pass (`ruff check python recorder tests` and `pytest -q`).
- [ ] Web checks pass (`npm run lint --prefix web`, `npm run test --prefix web`, `npm run build --prefix web`).
- [ ] No secrets, `.env*` files, local absolute paths, or untracked runtime caches are committed.
- [ ] Documentation updated if user-facing behavior changed.
