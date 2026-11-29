import json

import pytest

from chaoslab import baseline
from chaoslab.datasets import generate
from chaoslab.runner import benchmark


@pytest.mark.parametrize("agent, expected", [("oracle", 1), ("noop", 0)])
def test_run_control(agent, expected):
    config = dict(dataset="catalog", seed=77, level="rough", agent=agent)
    result = benchmark(config)
    assert result["scores"]["repair_f1"] == expected
    assert result["idempotent"]
    assert result["config"] == config
    assert result["dirty"] and result["cleaned"] and result["injected"] and result["statuses"]
    json.dumps(result, allow_nan=False)


def test_rule_baseline_preserves_clean_rows():
    clean = generate("sensors", 23)
    assert baseline.clean(clean, "sensors").equals(clean)


def test_summary_omits_cell_values():
    result = benchmark(dict(dataset="orders", seed=23, level="rough", agent="baseline"), detail=False)
    assert "dirty" not in result
    assert "cleaned" not in result
    assert result["scores"]["repair_f1"] > 0
