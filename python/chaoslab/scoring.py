"""Cell-level benchmark metrics and independent duplicate metrics."""

from datetime import datetime
import math

import pandas as pd

from .chaos import convert
from .ledger import replay, same


def matches(value, truth, field):
    if pd.isna(value):
        return False
    if field.kind in {"integer", "number"}:
        try:
            return math.isclose(float(value), float(truth), rel_tol=1e-9, abs_tol=1e-9)
        except (TypeError, ValueError):
            return False
    if field.kind in {"timestamp", "date"}:
        for pattern in (None, "%Y/%m/%d", "%Y/%m/%d %H:%M:%S %z"):
            try:
                actual = datetime.fromisoformat(str(value)) if pattern is None else datetime.strptime(value, pattern)
                expected = datetime.fromisoformat(truth)
                return actual == expected if field.kind == "timestamp" else actual.date() == expected.date()
            except (TypeError, ValueError):
                pass
        return False
    return bool(value == truth)


def oracle(dirty, ledger):
    return replay(dirty, ledger, inverse=True)


def no_op(dirty):
    return dirty.copy()


def score(clean, dirty, repaired, ledger, schema):
    if not repaired.index.is_unique or not repaired.columns.is_unique:
        raise ValueError("Cleaner output must have unique row IDs and columns")
    columns = list(clean.columns)
    output = dict(zip(repaired.index, repaired.reindex(columns=columns).itertuples(index=False, name=None)))
    truth = dict(zip(clean.index, clean.itertuples(index=False, name=None)))
    corrupted = dict(zip(dirty.index, dirty.itertuples(index=False, name=None)))
    injected = {}
    duplicates = set()
    row_kinds = {}
    for entry in ledger:
        if entry.column is None:
            duplicates.add(entry.row_id)
            row_kinds.setdefault(entry.source_id, set()).add(entry.kind)
        elif entry.row_id in truth:
            injected.setdefault((entry.row_id, entry.column), set()).add(entry.kind)
    injected = {
        (row, col): kinds for (row, col), kinds in injected.items()
        if not same(truth[row][clean.columns.get_loc(col)], corrupted[row][clean.columns.get_loc(col)])
    }
    for (row, _), kinds in injected.items():
        row_kinds.setdefault(row, set()).update(kinds)
    marker_index = {col: columns.index(unit[0]) for col, unit in schema.units.items()}
    fields = tuple(schema.fields.values())
    restored = 0
    changed = 0
    damage = 0
    valid = 0
    by_type = {
        kind: {"injected": 0, "restored": 0, "correct_in_affected_rows": 0, "damaged_in_affected_rows": 0}
        for kinds in row_kinds.values() for kind in kinds
    }
    statuses = {}
    for row, original in truth.items():
        result = output.get(row)
        for index, (col, field) in enumerate(zip(columns, fields)):
            prior = corrupted[row][index]
            value = result[index] if result is not None else None
            was_changed = result is None or col not in repaired.columns or not same(value, prior)
            equivalent = matches(value, original[index], field)
            if col in marker_index and result is not None:
                marker = marker_index[col]
                unit, canonical = result[marker], original[marker]
                if isinstance(unit, str) and unit in schema.units[col][1:]:
                    try:
                        equivalent = matches(convert(float(value), unit, canonical), original[index], field)
                    except (TypeError, ValueError):
                        equivalent = False
                else:
                    equivalent = False
            changed += was_changed
            kinds = injected.get((row, col), ())
            if kinds:
                is_repair = was_changed and equivalent
                restored += is_repair
                statuses[row, col] = "fixed" if is_repair else "missed"
                for kind in kinds:
                    counts = by_type[kind]
                    counts["injected"] += 1
                    counts["restored"] += is_repair
            else:
                is_damage = not equivalent and was_changed
                for kind in row_kinds.get(row, ()):
                    by_type[kind]["correct_in_affected_rows"] += 1
                    by_type[kind]["damaged_in_affected_rows"] += is_damage
                if is_damage:
                    damage += 1
                    statuses[row, col] = "damaged"
            if result is not None and field.valid(value):
                valid += 1
    extra = set(output) - set(corrupted)
    added_cells = len(extra) * len(columns)
    changed += added_cells
    damage += added_cells
    for row in set(output) - set(truth):
        valid += sum(field.valid(value) for field, value in zip(fields, output[row]))
    removed = set(corrupted) - set(output)
    removed_duplicates = len(duplicates & removed)
    opportunities = len(injected)
    correct = clean.size - opportunities
    recall = restored / opportunities if opportunities else 1.0
    precision = restored / changed if changed else float(not opportunities)
    damage_rate = damage / correct if correct else float(bool(damage))
    keys = list(schema.keys)
    key_valid = (
        all(key in repaired for key in keys) and not repaired[keys].isna().any().any()
        and not repaired.duplicated(keys).any()
    )
    return {
        "repair_f1": 2 * precision * recall / (precision + recall) if precision + recall else 0.0,
        "precision": precision,
        "recovery_rate": recall,
        "damage_rate": damage_rate,
        "net_score": 100 * (recall - damage_rate),
        "restored_cells": restored,
        "injected_cells": opportunities,
        "changed_cells": changed,
        "damaged_cells": damage,
        "duplicate_precision": removed_duplicates / len(removed) if removed else None,
        "duplicate_recall": removed_duplicates / len(duplicates) if duplicates else None,
        "duplicate_count": len(duplicates),
        "per_type": by_type,
        "cell_statuses": statuses,
        "schema_validity": valid / (len(repaired) * len(columns)) if len(repaired) else None,
        "valid_primary_keys": bool(key_valid),
        "retained_truth_rows": len(set(output) & set(truth)),
        "output_rows": len(output),
    }
