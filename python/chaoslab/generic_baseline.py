"""Schema-only generic baseline cleaner written without knowledge of corruption recipes.

Uses only SCHEMAS (column kinds, valid ranges, enums, canonical ISO date/timestamp
formats): trims whitespace, drops exact duplicates, normalizes categorical case by
matching allowed values, parses standard dates, imputes nulls with medians/modes,
and clips numeric values to valid schema ranges. Not tuned on any seed.
"""

from datetime import datetime

import numpy as np
import pandas as pd

from .datasets import SCHEMAS


def _parse_iso_or_slash(value, kind):
    if value is None or pd.isna(value):
        return value
    text = str(value).strip()
    for pattern in (None, "%Y/%m/%d", "%Y/%m/%d %H:%M:%S %z"):
        try:
            stamp = datetime.fromisoformat(text) if pattern is None else datetime.strptime(text, pattern)
            if kind == "timestamp":
                return stamp.isoformat() if stamp.tzinfo else value
            return stamp.date().isoformat()
        except ValueError:
            continue
    return value


def clean(df, name):
    schema = SCHEMAS[name]
    out = df.copy().drop_duplicates()

    for column, field in schema.fields.items():
        if column not in out.columns:
            continue

        if field.kind == "text":
            out[column] = out[column].map(lambda v: v.strip() if isinstance(v, str) else v)
            if field.choices:
                by_lower = {choice.casefold(): choice for choice in field.choices}
                out[column] = out[column].map(
                    lambda v: by_lower.get(v.casefold(), v) if isinstance(v, str) else v
                )
            valid_vals = out[column][out[column].map(field.valid)]
            if not valid_vals.empty:
                mode_series = valid_vals.mode(dropna=True)
                if not mode_series.empty:
                    fill_val = mode_series.iloc[0]
                    out[column] = out[column].map(lambda v: fill_val if pd.isna(v) else v)

        elif field.kind in {"date", "timestamp"}:
            out[column] = out[column].map(lambda v: _parse_iso_or_slash(v, field.kind))

        elif field.kind in {"integer", "number"}:
            numeric = pd.to_numeric(out[column], errors="coerce").replace([np.inf, -np.inf], np.nan)
            in_range = numeric.between(field.minimum, field.maximum, inclusive="both")
            median = numeric[in_range].median()
            repaired = numeric.clip(field.minimum, field.maximum)
            if pd.notna(median):
                repaired = repaired.fillna(median)
            if field.kind == "integer":
                repaired = repaired.round()
            out[column] = pd.Series(
                [before if pd.notna(before) and before == after else after
                 for before, after in zip(out[column], repaired)],
                index=out.index,
                dtype=object,
            )

    return out
