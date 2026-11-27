"""Corrupt synthetic data without changing its truth table."""

from datetime import datetime
import math

import numpy as np

from .datasets import FX_INR_PER_USD, LB_PER_KG
from .ledger import Change, same


KINDS = (
    "exact_duplicate", "near_duplicate", "missing", "mixed_units", "category_typo",
    "date_format", "numeric_outlier", "text_junk", "invalid", "swap",
)
PRESETS = {
    "calm": dict.fromkeys(KINDS, 2),
    "rough": dict(zip(KINDS, (4, 4, 12, 10, 8, 8, 6, 8, 5, 6))),
    "brutal": dict(zip(KINDS, (10, 12, 27, 25, 22, 20, 19, 23, 15, 16))),
}


def convert(value, unit, target):
    if unit == target:
        return value
    if (unit, target) == ("C", "F"):
        return value * 1.8 + 32
    if (unit, target) == ("F", "C"):
        return (value - 32) / 1.8
    factors = {("USD", "INR"): FX_INR_PER_USD, ("kg", "lb"): LB_PER_KG}
    if (unit, target) in factors:
        return value * factors[unit, target]
    return value / factors[target, unit]


def corrupt(clean, schema, seed, intensities):
    if set(intensities) - set(KINDS):
        raise ValueError("Unknown corruption")
    if any(not math.isfinite(value) or not 0 <= value <= 100 for value in intensities.values()):
        raise ValueError("Intensities must be finite percentages")
    dirty = clean.copy()
    ledger = []
    columns = list(schema.fields)
    numeric = [c for c, field in schema.fields.items() if field.kind in {"number", "integer"}]
    dates = [c for c, field in schema.fields.items() if field.kind in {"date", "timestamp"}]
    categories = [c for c, field in schema.fields.items() if field.choices]
    texts = [c for c, field in schema.fields.items() if field.kind == "text" and c not in schema.keys]
    near_fields = [c for c in texts if not schema.fields[c].choices and not schema.fields[c].pattern]
    if not near_fields:
        near_fields = ["status"]
    row_ids = clean.index.to_numpy()
    next_row = len(clean)

    def set_cell(row, column, value, kind):
        before = dirty.at[row, column]
        if not same(before, value):
            dirty.at[row, column] = value
            ledger.append(Change(row, kind, column, before, value))

    for offset, kind in enumerate(KINDS):
        rng = np.random.default_rng(np.random.SeedSequence([seed, offset]))
        rate = intensities.get(kind, 0) / 100
        selected = row_ids[rng.random(len(row_ids)) < rate]
        for row in selected:
            if kind in {"exact_duplicate", "near_duplicate"}:
                inserted = tuple(clean.loc[row])
                dirty.loc[next_row] = list(inserted)
                ledger.append(Change(next_row, kind, None, None, inserted, int(row)))
                if kind == "near_duplicate":
                    column = str(rng.choice(near_fields))
                    set_cell(next_row, column, f" {str(dirty.at[next_row, column]).upper()}~ ", kind)
                next_row += 1
                continue
            if kind == "missing":
                weights = [3 if c in numeric else 1 for c in columns]
                probabilities = np.array(weights) / sum(weights)
                column = str(rng.choice(columns, p=probabilities if rng.random() < 0.5 else None))
                set_cell(row, column, None, kind)
                continue
            if kind == "mixed_units":
                column = str(rng.choice(list(schema.units)))
                marker, first, second = schema.units[column]
                value, unit = dirty.at[row, column], dirty.at[row, marker]
                if value is not None and unit in {first, second}:
                    target = first if unit == second else second
                    set_cell(row, column, convert(value, unit, target), kind)
                    set_cell(row, marker, target if rng.random() < 0.5 else None, kind)
                continue
            if kind == "swap":
                left, right = schema.swaps[int(rng.integers(len(schema.swaps)))]
                left_value, right_value = dirty.at[row, left], dirty.at[row, right]
                set_cell(row, left, right_value, kind)
                set_cell(row, right, left_value, kind)
                continue
            eligible = {
                "category_typo": categories, "date_format": dates, "numeric_outlier": numeric,
                "text_junk": texts, "invalid": numeric + (["email"] if "email" in columns else []),
            }[kind]
            column = str(rng.choice(eligible))
            before = dirty.at[row, column]
            if before is None:
                continue
            if kind == "category_typo":
                value = f"{str(before).upper()} " if rng.random() < 0.5 else str(before) + "~"
            elif kind == "date_format":
                stamp = datetime.fromisoformat(before)
                value = (
                    "2024-02-31" if rng.random() < 0.35 else
                    stamp.strftime("%Y/%m/%d %H:%M:%S %z" if stamp.tzinfo else "%Y/%m/%d")
                )
            elif kind == "numeric_outlier":
                value = before * int(rng.choice((10, -1, 1000)))
            elif kind == "text_junk":
                value = str(rng.choice(("  ", "\u200b", "Ã©"))) + str(before) + "\u00a0"
            else:
                field = schema.fields[column]
                value = "invalid-email" if column == "email" else (
                    field.minimum - 1 if field.minimum is not None and rng.random() < 0.5
                    else field.maximum + 1
                )
            set_cell(row, column, value, kind)
    return dirty, tuple(ledger)
