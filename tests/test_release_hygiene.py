"""Pre-public release hygiene and number traceability checks."""

import json
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[1]


def test_license_and_pyodide_notices_exist():
    license_text = (ROOT / "LICENSE").read_text(encoding="utf-8")
    assert "MIT License" in license_text
    assert (ROOT / "web" / "public" / "notices" / "Pyodide-LICENSE.txt").is_file()
    assert (ROOT / "web" / "public" / "notices" / "SOURCES.txt").is_file()
    for doc in ("CONTRIBUTING.md", "SECURITY.md", "CHANGELOG.md", "docs/ARCHITECTURE.md"):
        assert (ROOT / doc).is_file(), f"Missing release documentation: {doc}"


def test_eval_summary_traces_to_latest_json():
    latest = json.loads((ROOT / "evals" / "results" / "latest.json").read_text(encoding="utf-8"))
    summary = json.loads((ROOT / "web" / "public" / "replays" / "eval-summary.json").read_text(encoding="utf-8"))
    seeds_v2 = json.loads((ROOT / "evals" / "held_out_seeds_v2.json").read_text(encoding="utf-8"))
    assert summary["totalTrials"] == len(latest["trials"])
    assert summary["uniqueCasesTotal"] == latest["uniqueCasesTotal"]
    assert summary["seeds"] == seeds_v2["seeds"]
    assert summary["seedsSha256"] == seeds_v2["canonicalSeedsSha256"]


def test_no_private_paths_or_budget_tracked():
    tracked = subprocess.check_output(["git", "ls-files"], cwd=ROOT, text=True).splitlines()
    assert "recorder/.budget.json" not in tracked
    assert not any(path.startswith("spike/assets/") for path in tracked)
    assert not any(path.endswith(".env") for path in tracked)
    forbidden_local = "".join(["/", "Users", "/"])
    forbidden_session = "".join(["files-", "pasted-", "by-the-user"])
    for rel in tracked:
        if rel.endswith((".png", ".json")):
            continue
        text = (ROOT / rel).read_text(encoding="utf-8", errors="ignore")
        assert forbidden_local not in text, f"Local absolute path found in {rel}"
        assert forbidden_session not in text, f"Private session path found in {rel}"
