import pandas as pd
import pytest

from chaoslab import baseline, generic_baseline
from chaoslab.chaos import KINDS, PRESETS, corrupt
from chaoslab.datasets import SCHEMAS, generate
from chaoslab.ledger import replay
from chaoslab.scoring import no_op, oracle, score


@pytest.mark.parametrize("name", SCHEMAS)
@pytest.mark.parametrize("seed", (0, 77))
def test_full_ledger_and_baselines(name, seed):
    schema = SCHEMAS[name]
    clean = generate(name, seed)
    pd.testing.assert_frame_equal(clean, generate(name, seed))
    assert len(clean) == schema.rows
    assert not clean.duplicated(list(schema.keys)).any()
    assert all(clean[col].map(field.valid).all() for col, field in schema.fields.items())
    dirty, ledger = corrupt(clean, schema, seed, PRESETS["brutal"])
    repeat, repeat_ledger = corrupt(clean, schema, seed, PRESETS["brutal"])
    pd.testing.assert_frame_equal(repeat, dirty)
    assert ledger == repeat_ledger
    assert set(entry.kind for entry in ledger) == set(KINDS)
    pd.testing.assert_frame_equal(replay(clean, ledger), dirty)
    repaired = oracle(dirty, ledger)
    pd.testing.assert_frame_equal(repaired, clean)
    ideal = score(clean, dirty, repaired, ledger, schema)
    assert ideal["repair_f1"] == 1
    assert ideal["damage_rate"] == 0
    assert ideal["net_score"] == 100
    assert ideal["duplicate_precision"] == ideal["duplicate_recall"] == 1
    untouched = score(clean, dirty, no_op(dirty), ledger, schema)
    assert untouched["repair_f1"] == untouched["recovery_rate"] == 0
    assert untouched["damage_rate"] == untouched["net_score"] == 0
    assert untouched["duplicate_recall"] == 0


def test_damage_and_wrong_repairs_affect_precision():
    schema = SCHEMAS["orders"]
    clean = generate("orders", 15)
    dirty, ledger = corrupt(clean, schema, 23, {"invalid": 10})
    repaired = clean.drop(index=0).copy()
    repaired.at[1, "customer"] = "Unknown"
    results = score(clean, dirty, repaired, ledger, schema)
    assert results["damaged_cells"] == 11
    assert results["precision"] < 1
    assert results["repair_f1"] < 1
    assert results["retained_truth_rows"] == schema.rows - 1


def test_no_errors_and_no_changes_scores_maximum():
    schema = SCHEMAS["catalog"]
    clean = generate("catalog", 13)
    dirty, ledger = corrupt(clean, schema, 13, {})
    assert not ledger
    assert score(clean, dirty, no_op(dirty), ledger, schema)["repair_f1"] == 1


@pytest.mark.parametrize("intensity", (-1, 101, float("nan")))
def test_rejects_invalid_intensity(intensity):
    schema = SCHEMAS["catalog"]
    with pytest.raises(ValueError, match="intensities|Intensities"):
        corrupt(generate("catalog", 0), schema, 0, {"missing": intensity})


def test_per_type_damage_uses_correct_cells_in_affected_rows():
    schema = SCHEMAS["orders"]
    clean = generate("orders", 15)
    dirty, ledger = corrupt(clean, schema, 23, {"invalid": 10})
    repaired = oracle(dirty, ledger)
    affected = ledger[0].row_id
    outside = next(row for row in clean.index if row not in {change.row_id for change in ledger})
    repaired.at[affected, "customer"] = "Unknown"
    repaired.at[outside, "customer"] = "Unknown"
    result = score(clean, dirty, repaired, ledger, schema)
    assert result["damaged_cells"] == 2
    assert result["per_type"]["invalid"]["damaged_in_affected_rows"] == 1


@pytest.mark.parametrize("name", SCHEMAS)
@pytest.mark.parametrize("seed", (23, 77))
def test_baseline_is_idempotent(name, seed):
    schema = SCHEMAS[name]
    dirty, _ = corrupt(generate(name, seed), schema, seed, PRESETS["brutal"])
    once = baseline.clean(dirty, name)
    twice = baseline.clean(once, name)
    pd.testing.assert_frame_equal(once, twice)


@pytest.mark.parametrize("name", SCHEMAS)
def test_generic_baseline_runs_on_schema_alone(name):
    schema = SCHEMAS[name]
    dirty, _ = corrupt(generate(name, 0), schema, 0, PRESETS["rough"])
    cleaned = generic_baseline.clean(dirty, name)
    assert isinstance(cleaned, pd.DataFrame)
    assert cleaned.index.is_unique
    assert list(cleaned.columns) == list(dirty.columns)
