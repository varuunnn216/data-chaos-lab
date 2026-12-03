"""Create a serializable scorecard and cell diff for static and live runs."""

from time import perf_counter
import inspect

import pandas as pd

from . import baseline, generic_baseline
from .chaos import PRESETS, corrupt
from .datasets import SCHEMAS, generate
from .scoring import no_op, oracle, score

AGENTS = {
    "baseline": {
        "name": "Rule-based cleaner",
        "plan": "Normalize text, categories and dates, deduplicate, infer missing unit markers, then impute and clip numeric values.",
    },
    "generic_baseline": {
        "name": "Generic baseline (schema-only)",
        "plan": "Trim whitespace, drop exact duplicates, match allowed enum values, parse dates, impute nulls with medians/modes, and clip to valid ranges.",
    },
    "noop": {"name": "No-op", "plan": "Return the corrupted input unchanged."},
    "oracle": {"name": "Oracle", "plan": "Reverse the mutation ledger to restore the clean reference."},
}


def data_value(value):
    if pd.isna(value):
        return None
    return value.item() if hasattr(value, "item") else value


def benchmark(config, *, detail=True, cleaner=None):
    dataset, seed, level, agent = (config[key] for key in ("dataset", "seed", "level", "agent"))
    schema = SCHEMAS[dataset]
    clean = generate(dataset, seed)
    intensity = config.get("intensity") if level == "custom" else PRESETS[level]
    dirty, ledger = corrupt(clean, schema, seed, intensity)
    if cleaner is None:
        if agent == "baseline":
            def cleaner(frame):
                return baseline.clean(frame, dataset)
            code = inspect.getsource(baseline)
        elif agent == "generic_baseline":
            def cleaner(frame):
                return generic_baseline.clean(frame, dataset)
            code = inspect.getsource(generic_baseline)
        elif agent == "noop":
            cleaner = no_op
            code = inspect.getsource(no_op)
        elif agent == "oracle":
            def cleaner(frame):
                return oracle(frame, ledger)
            code = inspect.getsource(oracle)
        else:
            raise ValueError("Choose a known cleaning agent.")
    else:
        code = config["code"]

    start = perf_counter()
    repaired = cleaner(dirty.copy())
    runtime = (perf_counter() - start) * 1000
    if not isinstance(repaired, pd.DataFrame) or len(repaired) > 3 * len(dirty):
        raise ValueError("Cleaner must return a bounded pandas DataFrame.")
    scored = score(clean, dirty, repaired, ledger, schema)
    statuses = scored.pop("cell_statuses")
    for key in ("valid_primary_keys",):
        scored[key] = bool(scored[key])
    if agent == "oracle":
        idempotent = repaired.equals(oracle(repaired, ()))
    else:
        idempotent = repaired.equals(cleaner(repaired.copy()))
    result = {
        "config": {key: value for key, value in config.items() if key != "code"},
        "scores": scored, "idempotent": idempotent, "runtimeMs": runtime,
        "dirtyRows": len(dirty), "cleanRows": len(clean),
    }
    if not detail:
        return result
    columns = list(clean.columns)
    def rows(frame):
        return [[int(row), *map(data_value, values)] for row, values in
                zip(frame.index, frame.reindex(columns=columns).itertuples(index=False, name=None))]
    injected = {(entry.row_id, entry.column) for entry in ledger if entry.column is not None}
    result.update({
        "columns": columns, "dirty": rows(dirty), "cleaned": rows(repaired),
        "injected": [[int(row), columns.index(column)] for row, column in sorted(injected)],
        "statuses": [[int(row), columns.index(column), status] for (row, column), status in statuses.items()],
        "duplicates": [int(entry.row_id) for entry in ledger if entry.column is None],
        "code": code, "plan": AGENTS.get(agent, {}).get("plan", "Validated packaged agent."),
    })
    return result
