"""Deterministic schema-based cleaning for synthetic lab tables."""

from datetime import datetime
from difflib import get_close_matches
import re
import unicodedata

import numpy as np
import pandas as pd

from .datasets import SCHEMAS

JUNK = str.maketrans({"\u200b": "", "\ufeff": "", "\u00a0": " "})


def normalized(value):
    value = unicodedata.normalize("NFKC", value.replace("Ã©", ""))
    return value.translate(JUNK).strip()


def timestamp(value, kind):
    if value is None or pd.isna(value):
        return None
    for pattern in (None, "%Y/%m/%d", "%Y/%m/%d %H:%M:%S %z"):
        try:
            stamp = datetime.fromisoformat(str(value)) if pattern is None else datetime.strptime(value, pattern)
            return stamp.isoformat() if kind == "timestamp" and stamp.tzinfo else (
                stamp.date().isoformat() if kind == "date" else None
            )
        except ValueError:
            continue
    return None


def category(value, choices):
    if not isinstance(value, str):
        return None
    by_case = {choice.casefold(): choice for choice in choices}
    token = value.casefold().strip().strip("~")
    if token in by_case:
        return by_case[token]
    close = get_close_matches(token, by_case, n=1, cutoff=0.8)
    return by_case[close[0]] if close else None


def _dedup_by_signature(out, schema):
    signature = out.copy()
    for column, field in schema.fields.items():
        if field.kind == "text":
            signature[column] = signature[column].map(
                lambda value: re.sub(r"~$", "", value).casefold() if isinstance(value, str) else value
            )
    return out.loc[~signature.duplicated()].copy()


def clean(df, name):
    schema = SCHEMAS[name]
    out = df.copy().drop_duplicates()
    for column, field in schema.fields.items():
        if field.kind == "text":
            out[column] = out[column].map(lambda value: normalized(value) if isinstance(value, str) else value)
        if field.choices:
            out[column] = out[column].map(lambda value: category(value, field.choices))
        if field.kind in {"date", "timestamp"}:
            out[column] = out[column].map(lambda value: timestamp(value, field.kind))
    # Match structurally equivalent copies before imputing any data.
    out = _dedup_by_signature(out, schema)

    for column, (marker, *units) in schema.units.items():
        numeric = pd.to_numeric(out[column], errors="coerce")
        medians = {unit: numeric[out[marker].eq(unit)].median() for unit in units}
        known = {unit: median for unit, median in medians.items() if pd.notna(median)}
        for row in out.index[out[marker].isna() & numeric.notna()]:
            if known:
                value = numeric.at[row]
                out.at[row, marker] = min(known, key=lambda unit: abs(value - known[unit]) / max(abs(known[unit]), 1))

    for column, field in schema.fields.items():
        if field.kind not in {"integer", "number"}:
            continue
        numeric = pd.to_numeric(out[column], errors="coerce").replace([np.inf, -np.inf], np.nan)
        plausible = numeric.between(field.minimum, field.maximum)
        median = numeric[plausible].median()
        clipped = numeric.clip(field.minimum, field.maximum)
        if pd.notna(median):
            clipped = clipped.fillna(median)
        if field.kind == "integer":
            clipped = clipped.round()
        # Preserve scalar type and representation where no repair is required.
        out[column] = pd.Series(
            [before if pd.notna(before) and before == after else after
             for before, after in zip(out[column], clipped)],
            index=out.index, dtype=object,
        )
    # Re-deduplicate after unit inference and numeric repair so clean(clean(df)) == clean(df).
    return _dedup_by_signature(out, schema)
