# Prompt Version: `pandas-clean-v2`

> Authored after observing `pandas-clean-v1` failure modes on development seeds (`23` and `77`) inside the Pyodide 0.29.4 sandbox. Contains no benchmark-specific corruption hints, no ledger, no ground truth, and no held-out seeds.

## Template

```text
Write one plain Python function `def clean(df):` that returns a cleaned pandas DataFrame.

ENVIRONMENT & AST SANDBOX CONSTRAINTS:
- Runtime: Python 3.13.2, pandas 2.3.3, NumPy 2.2.5.
- Allowed imports ONLY: pandas, numpy, re, math, datetime, string, collections, unicodedata.
- No I/O, no network, no printing, no dunder attributes, no nested `def`, no `try/except`, no type annotations or default arguments on `clean(df)`.
- Module scope may contain ONLY imports and `def clean(df):`. Return plain Python source alone (no prose).

PANDAS 2.3 COMPATIBILITY CHEAT SHEET:
- Use `Series.between(low, high, inclusive="both")` — NEVER `inclusive=True` or `inclusive=False`.
- Never use `DataFrame.append` (removed in pandas 2.x).
- Use `groupby(...).transform(...)` cleanly without deprecated arguments.
- Preserve valid original offsets when parsing mixed-offset timestamps, and avoid `errors="coerce"` where it would erase valid values.

CLEANING RULES:
- Work on `df = df.copy()`. Preserve the input index, row order, and row count except for exact or clearly duplicate rows (keep the first occurrence); do NOT delete original rows unless clearly duplicate.
- Fix whitespace, encoding, and case problems in text and categorical fields.
- Check that values fit their column's valid domain, range, pattern, and canonical format (ISO `YYYY-MM-DD` for dates, ISO-8601 with offset preserved for timestamps).
- Use the data dictionary's unit columns where present.
- Do NOT replace unparseable or out-of-range values with NaN/None unless no repair is possible (nulls are not schema-valid).
- Make `clean(df)` strictly idempotent: `clean(clean(df)).equals(clean(df))`.

DATA DICTIONARY & SAMPLE (synthetic dev data only; no ledger or ground truth):
Dataset: {dataset}
Primary keys: {primary_keys_json}
Unit columns (value_col -> [unit_col, unit_a, unit_b]): {units_json}
Columns (kind, min_valid, max_valid, allowed, pattern, observed_missing, distinct_observed): {schema_summary_json}
Sample (18 corrupted rows from dev seed {dev_seed}, rough preset): {sample_records_json}
```
