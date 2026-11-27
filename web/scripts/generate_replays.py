"""Generate the static, development-only example runs."""

import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "python"))

from chaoslab.chaos import KINDS, PRESETS
from chaoslab.datasets import SCHEMAS
from chaoslab.runner import AGENTS, benchmark

DEST = ROOT / "web" / "public" / "replays"
SEEDS = (23, 77)


def write(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(",", ":")) + "\n")


def main():
    DEST.mkdir(parents=True, exist_ok=True)
    index = []
    for dataset in SCHEMAS:
        for seed in SEEDS:
            for level in PRESETS:
                for agent in AGENTS:
                    config = {"dataset": dataset, "seed": seed, "level": level, "agent": agent}
                    result = benchmark(config)
                    name = f"{dataset}-{seed}-{level}-{agent}"
                    write(DEST / f"{name}.json", result)
                    index.append({key: result[key] for key in (
                        "config", "scores", "runtimeMs", "dirtyRows", "cleanRows", "idempotent",
                    )})
    write(DEST / "index.json", {"runs": index, "presets": PRESETS, "kinds": KINDS, "seeds": SEEDS})


if __name__ == "__main__":
    main()
