"""Render evals/results/interim.md from evals/results/interim.json (pure JSON aggregation)."""

from collections import defaultdict
import json
from pathlib import Path
import sys


def fmt_pct(val):
    if val is None:
        return "—"
    return f"{val * 100:.2f}%"


def fmt_f(val, digits=4):
    if val is None:
        return "—"
    return f"{val:.{digits}f}"


def mean_minmax(values, pct=False):
    clean = [v for v in values if v is not None]
    if not clean:
        return "—"
    avg = sum(clean) / len(clean)
    lo, hi = min(clean), max(clean)
    if pct:
        return f"{avg * 100:.2f}% ({lo * 100:.2f}%–{hi * 100:.2f}%)"
    return f"{avg:.4f} ({lo:.4f}–{hi:.4f})"


def main():
    src = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("evals/results/interim.json")
    dst = Path(sys.argv[2]) if len(sys.argv) > 2 else Path("evals/results/interim.md")
    data = json.loads(src.read_text())
    env = data["environment"]
    trials = data["trials"]

    by_agent = defaultdict(list)
    for t in trials:
        by_agent[t["agent"]].append(t)

    agent_order = ["oracle", "baseline", "noop"] + sorted(
        a for a in by_agent if a not in {"oracle", "baseline", "noop"}
    )

    lines = [
        "# Data Chaos Lab — INTERIM Evaluation Report",
        "",
        "> **STATUS: INTERIM** — Partial recording coverage (v1 pass 1 only; `groq/openai/gpt-oss-20b` covers `orders` only, `gemini/gemini-3.1-flash-lite` covers `orders`, `sensors`, and `catalog`). Do not quote incomplete agent comparisons as final v1 results.",
        "",
        "## 1. Setup & Versions",
        "",
        f"- **Execution sandbox**: {env['sandbox']}",
        f"- **Run timestamp (UTC)**: `{data['startedAt']}` → `{data['completedAt']}` ({data['elapsedSeconds']:.1f} s elapsed)",
        f"- **Runtime versions**: Pyodide `{env['pyodide']}`, Python `{env['python']}`, pandas `{env['pandas']}`, NumPy `{env['numpy']}`, Chrome `{env['chrome']}`",
        f"- **Host hardware**: {env['cpu']}, {env['systemMemoryBytes'] / (1024 ** 3):.1f} GiB RAM, peak WASM heap `{env['maxWasmHeapBytes'] / (1024 ** 2):.2f} MiB`",
        f"- **Frozen held-out seeds (20)**: `{', '.join(map(str, data['seeds']))}` (disjoint from dev seeds `23`, `77` and unit-test seed `0`)",
        f"- **Datasets (3)**: `{', '.join(data['datasets'])}` (orders: 1,000 rows; sensors: 2,000 rows; catalog: 600 rows)",
        f"- **Chaos presets (3)**: `{', '.join(data['levels'])}` → **{data['uniqueCasesTotal']} unique cases** (60 per dataset)",
        f"- **Total trials executed**: **{len(trials)}**",
        "",
        "### Evaluated Recorded Agents (Pass 1, `devSeed = 23`, `promptVersion = pandas-clean-v1`)",
        "",
        "| Agent | Dataset | Recording Slug | Generation Attempts |",
        "| --- | --- | --- | ---: |",
    ]
    for rec in data["recordedAgents"]:
        lines.append(f"| `{rec['id']}` | `{rec['dataset']}` | `{rec['slug']}` | {rec['attempts']} |")

    lines += [
        "",
        "## 2. Per-Agent Summary (All Evaluated Trials)",
        "",
        "Values show **mean (min–max)** across completed (`status == ok`) trials. Agent failures and infrastructure failures are reported separately.",
        "",
        "| Agent | Trials (Unique Cases) | OK | Agent Failures | Infra Failures | Repair F1 (mean, min–max) | Recovery (mean, min–max) | Collateral Damage (mean, min–max) | Dup Prec / Rec (mean) | Schema Validity (mean) | Valid PKs | Idempotent | Mean Runtime (ms) |",
        "| --- | ---: | ---: | ---: | ---: | --- | --- | --- | --- | ---: | ---: | ---: | ---: |",
    ]

    for agent in agent_order:
        items = by_agent[agent]
        ok = [t for t in items if t["status"] == "ok"]
        agent_fail = [t for t in items if t["failureClass"] == "agent"]
        infra_fail = [t for t in items if t["failureClass"] == "infrastructure"]
        unique_cases = len({(t["dataset"], t["seed"], t["level"]) for t in items})

        f1s = [t["scores"]["repair_f1"] for t in ok]
        recs = [t["scores"]["recovery_rate"] for t in ok]
        dmgs = [t["scores"]["damage_rate"] for t in ok]
        dp = [t["scores"]["duplicate_precision"] for t in ok if t["scores"]["duplicate_precision"] is not None]
        dr = [t["scores"]["duplicate_recall"] for t in ok if t["scores"]["duplicate_recall"] is not None]
        sv = [t["scores"]["schema_validity"] for t in ok if t["scores"]["schema_validity"] is not None]
        pks = sum(1 for t in ok if t["scores"]["valid_primary_keys"])
        idem = sum(1 for t in ok if t["idempotent"])
        rt = [t["runtimeMs"] for t in ok if t["runtimeMs"] is not None]

        dp_str = fmt_pct(sum(dp) / len(dp)) if dp else "—"
        dr_str = fmt_pct(sum(dr) / len(dr)) if dr else "—"
        sv_str = fmt_pct(sum(sv) / len(sv)) if sv else "—"
        pk_str = f"{pks}/{len(ok)}" if ok else "—"
        idem_str = f"{idem}/{len(ok)}" if ok else "—"
        rt_str = f"{sum(rt) / len(rt):.1f}" if rt else "—"

        lines.append(
            f"| `{agent}` | {len(items)} ({unique_cases}) | {len(ok)} | {len(agent_fail)} | {len(infra_fail)} "
            f"| {mean_minmax(f1s)} | {mean_minmax(recs, pct=True)} | {mean_minmax(dmgs, pct=True)} "
            f"| {dp_str} / {dr_str} | {sv_str} | {pk_str} | {idem_str} | {rt_str} |"
        )

    lines += [
        "",
        "## 3. Per-Dataset Breakdown",
        "",
        "| Dataset | Agent | Trials | OK | Agent Fail | Repair F1 (mean, min–max) | Recovery (mean, min–max) | Collateral Damage (mean, min–max) |",
        "| --- | --- | ---: | ---: | ---: | --- | --- | --- |",
    ]
    for dataset in data["datasets"]:
        for agent in agent_order:
            items = [t for t in by_agent[agent] if t["dataset"] == dataset]
            if not items:
                continue
            ok = [t for t in items if t["status"] == "ok"]
            af = sum(1 for t in items if t["failureClass"] == "agent")
            lines.append(
                f"| `{dataset}` | `{agent}` | {len(items)} | {len(ok)} | {af} "
                f"| {mean_minmax([t['scores']['repair_f1'] for t in ok])} "
                f"| {mean_minmax([t['scores']['recovery_rate'] for t in ok], pct=True)} "
                f"| {mean_minmax([t['scores']['damage_rate'] for t in ok], pct=True)} |"
            )

    lines += [
        "",
        "## 4. Per-Corruption-Type Results (Pooled Across OK Trials)",
        "",
        "Shows pooled cell recovery (`restored / injected`) and affected-row collateral damage (`damaged_in_affected_rows / correct_in_affected_rows`) for each non-trivial agent with completed trials.",
        "",
    ]
    for agent in [a for a in agent_order if a not in {"oracle", "noop"}]:
        ok = [t for t in by_agent[agent] if t["status"] == "ok"]
        if not ok:
            lines.append(f"### `{agent}` — No completed trials (0/{len(by_agent[agent])} OK)")
            lines.append("")
            continue
        agg = defaultdict(lambda: {"inj": 0, "res": 0, "corr": 0, "dmg": 0})
        for t in ok:
            for kind, stats in t["scores"]["per_type"].items():
                agg[kind]["inj"] += stats["injected"]
                agg[kind]["res"] += stats["restored"]
                agg[kind]["corr"] += stats["correct_in_affected_rows"]
                agg[kind]["dmg"] += stats["damaged_in_affected_rows"]
        lines += [
            f"### `{agent}` ({len(ok)} completed trials)",
            "",
            "| Corruption Type | Injected Cells | Restored Cells | Recovery Rate | Affected-Row Damage Rate |",
            "| --- | ---: | ---: | ---: | ---: |",
        ]
        for kind in sorted(agg):
            s = agg[kind]
            rec_r = fmt_pct(s["res"] / s["inj"]) if s["inj"] else "— (row-level)"
            dmg_r = fmt_pct(s["dmg"] / s["corr"]) if s["corr"] else "—"
            lines.append(f"| `{kind}` | {s['inj']} | {s['res']} | {rec_r} | {dmg_r} |")
        lines.append("")

    # Section 5: 10 worst cases (excluding noop, which is by definition 0.0)
    lines += [
        "## 5. Failure Analysis — 10 Worst Cases (Excluding `noop`)",
        "",
        "Ranked by runtime failure first (agent/infra crash), then lowest Repair F1, then highest Collateral Damage.",
        "",
    ]
    candidates = [t for t in trials if t["agent"] != "noop"]
    candidates.sort(
        key=lambda t: (
            0 if t["status"] != "ok" else 1,
            t["scores"]["repair_f1"] if t["status"] == "ok" else -1.0,
            -(t["scores"]["damage_rate"] if t["status"] == "ok" else 1.0),
            t["dataset"],
            t["seed"],
            t["level"],
        )
    )

    # Summarize any repeated failure signatures before listing the 10 worst individual trials
    fail_sigs = defaultdict(list)
    for t in candidates:
        if t["status"] != "ok":
            fail_sigs[(t["agent"], t["dataset"], t["failureClass"], t["errorType"], t["errorMessage"])].append(t)
    if fail_sigs:
        lines.append("### Repeated Runtime Failure Signatures")
        lines.append("")
        for (agent, dataset, fclass, etype, emsg), group in sorted(fail_sigs.items()):
            lines.append(
                f"- **`{agent}` on `{dataset}`**: {len(group)} trials failed (`{fclass}` / `{etype}`): `{emsg}`"
            )
        lines.append("")

    # Show 10 worst unique trials (and if >10 identical crashes, also show worst completed trials separately)
    lines += [
        "### 10 Worst Individual Trials",
        "",
        "| # | Agent | Dataset | Seed | Preset | Status | Repair F1 | Recovery | Collateral Damage | Error / Diagnostic |",
        "| ---: | --- | --- | ---: | --- | --- | ---: | ---: | ---: | --- |",
    ]
    for idx, t in enumerate(candidates[:10], 1):
        if t["status"] != "ok":
            lines.append(
                f"| {idx} | `{t['agent']}` | `{t['dataset']}` | {t['seed']} | `{t['level']}` | `{t['status']}` "
                f"| — | — | — | `{t['failureClass']}` / `{t['errorType']}`: `{t['errorMessage']}` |"
            )
        else:
            sc = t["scores"]
            lines.append(
                f"| {idx} | `{t['agent']}` | `{t['dataset']}` | {t['seed']} | `{t['level']}` | `ok` "
                f"| {fmt_f(sc['repair_f1'])} | {fmt_pct(sc['recovery_rate'])} | {fmt_pct(sc['damage_rate'])} "
                f"| PK valid: {sc['valid_primary_keys']}, idempotent: {t['idempotent']} |"
            )

    ok_non_noop = [t for t in candidates if t["status"] == "ok"]
    if candidates and candidates[0]["status"] != "ok" and ok_non_noop:
        ok_non_noop.sort(key=lambda t: (t["scores"]["repair_f1"], -t["scores"]["damage_rate"]))
        lines += [
            "",
            "### 10 Worst Completed (`ok`) Trials (Excluding Runtime Crashes & `noop`)",
            "",
            "| # | Agent | Dataset | Seed | Preset | Repair F1 | Recovery | Collateral Damage | Schema Validity | Idempotent |",
            "| ---: | --- | --- | ---: | --- | ---: | ---: | ---: | ---: | --- |",
        ]
        for idx, t in enumerate(ok_non_noop[:10], 1):
            sc = t["scores"]
            lines.append(
                f"| {idx} | `{t['agent']}` | `{t['dataset']}` | {t['seed']} | `{t['level']}` "
                f"| {fmt_f(sc['repair_f1'])} | {fmt_pct(sc['recovery_rate'])} | {fmt_pct(sc['damage_rate'])} "
                f"| {fmt_pct(sc['schema_validity'])} | {t['idempotent']} |"
            )

    lines += [
        "",
        "## 6. Limitations & Safe-to-Quote Guidance",
        "",
        "### Limitations",
        "- **INTERIM / single-pass coverage**: Recorded LLM cleaners reflect **pass 1 only** generated from a single dev seed (`devSeed = 23`, `rough` preset, 6-row sample).",
        "- **Partial Groq coverage**: `groq/openai/gpt-oss-20b` currently has only `orders` pass 1 recorded (60 unique cases); `sensors` and `catalog` are not yet recorded.",
        "- **No multi-pass variance**: Only one generated program per `(model, dataset)` is evaluated here; variance across generation passes is not yet measured.",
        "- **Synthetic benchmark**: All tables and corruptions are generated by `chaoslab` and represent controlled data-cleaning patterns rather than arbitrary production schemas.",
        "",
        "### Numbers Safe to Quote (with INTERIM / Single-Pass Caveat)",
        "- **Deterministic baselines (`oracle`, `noop`, `baseline`)**: Safe to quote across all **180 unique held-out cases** (20 frozen seeds × 3 datasets × 3 presets) inside Pyodide 0.29.4 / Python 3.13.2 / pandas 2.3.3.",
        "- **`gemini/gemini-3.1-flash-lite` (pass 1)**: Safe to quote as **INTERIM single-pass** results across all **180 unique held-out cases** (60 per dataset), with the caveat that only pass 1 (`devSeed = 23`) was evaluated.",
        "- **`groq/openai/gpt-oss-20b` (pass 1)**: Safe to quote **only for `orders` (60 unique held-out cases)** as an **INTERIM single-pass** result — do **not** quote cross-dataset aggregates for Groq.",
        "",
    ]

    dst.parent.mkdir(parents=True, exist_ok=True)
    dst.write_text("\n".join(lines))
    print(f"Wrote {dst} ({len(lines)} lines)")


if __name__ == "__main__":
    main()
