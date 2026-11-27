"""Ordered cell changes and inserted row snapshots."""

from dataclasses import dataclass

import pandas as pd


def same(left, right):
    if pd.isna(left) or pd.isna(right):
        return bool(pd.isna(left) and pd.isna(right))
    return bool(type(left) is type(right) and left == right)


@dataclass(frozen=True)
class Change:
    row_id: int
    kind: str
    column: str | None
    before: object
    after: object
    source_id: int | None = None


def replay(frame, ledger, *, inverse=False):
    output = frame.copy()
    for entry in reversed(ledger) if inverse else ledger:
        if entry.column is None:
            if inverse:
                output = output.drop(index=entry.row_id)
            else:
                output.loc[entry.row_id] = list(entry.after)
        else:
            output.at[entry.row_id, entry.column] = entry.before if inverse else entry.after
    return output
