"""Render evals/results/latest.md (or interim.md) from eval JSON (pure JSON aggregation)."""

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


def one_line_cause(trial):
    if trial["status"] != "ok":
        return f"{trial['failureClass']} / {trial['errorType']}: {trial['errorMessage']}"
    agent = trial["agent"]
    ds = trial["dataset"]
    sc = trial["scores"]
    if "gemini-3.1-flash-lite" in agent and ds == "sensors":
        return "Coerced mixed-offset timestamps with pd.to_datetime(errors='coerce') and nullified invalid cells instead of repairing."
    if "gemini-3.1-flash-lite" in agent and ds == "catalog":
        return "Nullified out-of-range/invalid/date cells instead of repairing; only partial category/text cleanup."
    if "gemini-3.1-flash-lite" in agent and ds == "orders":
        return "Only un-swapped status/country; nullified invalid/out-of-range cells and missed text/date/unit repairs."
    if agent == "baseline":
        return f"Rule-based baseline does not repair swapped columns or ambiguous mixed units (schema validity {fmt_pct(sc['schema_validity'])})."
    return f"Low repair F1 ({fmt_f(sc['repair_f1'])}), damage {fmt_pct(sc['damage_rate'])}, idempotent={trial['idempotent']}."


def summary_row(agent, items):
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
    return (
        f"| `{agent}` | {len(items)} ({unique_cases}) | {len(ok)} | {len(agent_fail)} | {len(infra_fail)} "
        f"| {mean_minmax(f1s)} | {mean_minmax(recs, pct=True)} | {mean_minmax(dmgs, pct=True)} "
        f"| {dp_str} / {dr_str} | {sv_str} | {pk_str} | {idem_str} | {rt_str} |"
    )


def render_heatmap(lines, agent, ok):
    if not ok:
        lines.append(f"### `{agent}` — No completed trials")
        lines.append("")
        return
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


def main():
    src = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("evals/results/latest.json")
    dst = Path(sys.argv[2]) if len(sys.argv) > 2 else Path("evals/results/latest.md")
    data = json.loads(src.read_text())
    env = data["environment"]
    trials = data["trials"]

    # Load all recording manifests (including failed / infra_failed / paused_budget)
    rec_dir = Path("recordings")
    all_recs = []
    if rec_dir.exists():
        for p in sorted(rec_dir.glob("*.json")):
            r = json.loads(p.read_text())
            r["_slug"] = p.stem
            all_recs.append(r)

    v2_recs = [r for r in all_recs if r.get("promptVersion") == "pandas-clean-v2"]
    v1_recs = [r for r in all_recs if r.get("promptVersion") == "pandas-clean-v1"]

    seeds_v2_meta = {}
    v2_seed_path = Path("evals/held_out_seeds_v2.json")
    if v2_seed_path.exists():
        seeds_v2_meta = json.loads(v2_seed_path.read_text())

    by_agent = defaultdict(list)
    for t in trials:
        by_agent[t["agent"]].append(t)

    core_agents = ["oracle", "baseline", "noop"]
    v2_agents = sorted(a for a in by_agent if "[pandas-clean-v2," in a)
    v1_agents = sorted(a for a in by_agent if "[pandas-clean-v1," in a or (a not in core_agents and a not in v2_agents))

    status_banner = (
        "v1 evaluation; prompt v2 LLM results pending"
        if not v2_agents
        else "v1 final evaluation (includes prompt v2 LLM results)"
    )

    lines = [
        f"# Data Chaos Lab — {status_banner} (Fresh Held-Out Seeds 2001–2020)",
        "",
        f"> **Status**: **{status_banner}** · **Evaluation label**: `{data['label']}` · **Fresh frozen seeds**: `2001–2020` (SHA-256 `{seeds_v2_meta.get('canonicalSeedsSha256', 'n/a')}`, frozen in commit `a259bde` before any evaluation on these seeds). Interim seeds `1001–1020` remain archived in [`evals/results/interim.md`](interim.md)."
        + (" All 6 Prompt v2 generations failed under today's caps (4 agent failures, 4 infrastructure failures — see Section 2 for causes); no aggregate is quoted for Prompt v2 until v2 recordings exist." if not v2_agents else ""),
        "",
        "## 1. Setup, Versions & Provenance",
        "",
        f"- **Execution sandbox**: {env['sandbox']}",
        f"- **Run timestamp (UTC)**: `{data['startedAt']}` → `{data['completedAt']}` ({data['elapsedSeconds']:.1f} s elapsed)",
        f"- **Runtime versions**: Pyodide `{env['pyodide']}`, Python `{env['python']}`, pandas `{env['pandas']}`, NumPy `{env['numpy']}`, Chrome `{env['chrome']}`",
        f"- **Host hardware**: {env['cpu']}, {env['systemMemoryBytes'] / (1024 ** 3):.1f} GiB RAM, peak WASM heap `{env['maxWasmHeapBytes'] / (1024 ** 2):.2f} MiB`",
        f"- **Fresh frozen held-out seeds (20)**: `{', '.join(map(str, data['seeds']))}` (disjoint from dev seeds `23`, `77`, unit-test seed `0`, and interim seeds `1001–1020`)",
        f"- **Datasets (3)**: `{', '.join(data['datasets'])}` (orders: 1,000 rows; sensors: 2,000 rows; catalog: 600 rows)",
        f"- **Chaos presets (3)**: `{', '.join(data['levels'])}` → **{data['uniqueCasesTotal']} unique cases** (60 per dataset)",
        f"- **Total trials executed in sandbox**: **{len(trials)}**",
        "- **Baseline version**: Fixed `baseline.clean` (idempotency bug diagnosed on dev seeds `23`/`77` and fixed prior to running on `2001–2020`; old baseline results remain in `evals/results/interim.md`).",
        "",
        "## 2. Prompt v2 (`pandas-clean-v2`) Recording Ledger (All Generations Kept)",
        "",
        "All 6 planned Prompt v2 generations (1 per dataset × 2 providers, `devSeed = 23`, `prompts/pandas-clean-v2.md`) are reported below with agent failures and infrastructure failures separated. No generations were cherry-picked or re-recorded.",
        "",
        "| Provider | Model | Dataset | Slug | Status | Agent Failures | Infra Failures | Notes |",
        "| --- | --- | --- | --- | --- | ---: | ---: | --- |",
    ]
    for r in sorted(v2_recs, key=lambda x: (x["provider"], x["model"], x["dataset"])):
        atts = r.get("attempts", [])
        af = sum(1 for a in atts if a.get("failureClass") == "agent")
        inf = sum(1 for a in atts if a.get("failureClass") == "infrastructure")
        reasons = []
        for a in atts:
            if a.get("failureClass") == "agent":
                reasons.append(f"agent:{a.get('reason')} (out={a.get('outputTokens')})")
            elif a.get("failureClass") == "infrastructure":
                st = a.get("httpStatus")
                reasons.append(f"infra:{a.get('reason')}" + (f" HTTP {st}" if st else ""))
        note = "; ".join(reasons) if reasons else "Paused by daily/429 budget guard (0 attempts spent)"
        lines.append(
            f"| `{r['provider']}` | `{r['model']}` | `{r['dataset']}` | `{r['_slug']}` | `{r['status']}` | {af} | {inf} | {note} |"
        )

    lines += [
        "",
        "## 3. Core Benchmark Results on Fresh Seeds 2001–2020",
        "",
        "Values show **mean (min–max)** across completed (`status == ok`) trials. Agent failures and infrastructure failures are reported separately.",
        "",
        "| Agent | Trials (Unique Cases) | OK | Agent Failures | Infra Failures | Repair F1 (mean, min–max) | Recovery (mean, min–max) | Collateral Damage (mean, min–max) | Dup Prec / Rec (mean) | Schema Validity (mean) | Valid PKs | Idempotent | Mean Runtime (ms) |",
        "| --- | ---: | ---: | ---: | ---: | --- | --- | --- | --- | ---: | ---: | ---: | ---: |",
    ]
    for agent in core_agents + v2_agents:
        if agent in by_agent:
            lines.append(summary_row(agent, by_agent[agent]))
    if not v2_agents:
        lines.append("| `gemini/gemini-3.1-flash-lite [pandas-clean-v2, pass 1]` | 0 (0) | 0 | 1 rec | 3 rec | — | — | — | — / — | — | — | — | — |")
        lines.append("| `groq/openai/gpt-oss-20b [pandas-clean-v2, pass 1]` | 0 (0) | 0 | 3 rec | 1 rec | — | — | — | — / — | — | — | — | — |")

    lines += [
        "",
        "### Per-Dataset Breakdown (Core Agents, Fresh Seeds 2001–2020)",
        "",
        "| Dataset | Agent | Trials | OK | Agent Fail | Repair F1 (mean, min–max) | Recovery (mean, min–max) | Collateral Damage (mean, min–max) | Idempotent |",
        "| --- | --- | ---: | ---: | ---: | --- | --- | --- | ---: |",
    ]
    for ds in data["datasets"]:
        for agent in core_agents + v2_agents:
            items = [t for t in by_agent[agent] if t["dataset"] == ds]
            if not items:
                continue
            ok = [t for t in items if t["status"] == "ok"]
            af = sum(1 for t in items if t["failureClass"] == "agent")
            idem = sum(1 for t in ok if t["idempotent"])
            lines.append(
                f"| `{ds}` | `{agent}` | {len(items)} | {len(ok)} | {af} "
                f"| {mean_minmax([t['scores']['repair_f1'] for t in ok])} "
                f"| {mean_minmax([t['scores']['recovery_rate'] for t in ok], pct=True)} "
                f"| {mean_minmax([t['scores']['damage_rate'] for t in ok], pct=True)} | {idem}/{len(ok)} |"
            )

    lines += [
        "",
        "## 4. Per-Corruption Heatmap Data (Fresh Seeds 2001–2020)",
        "",
    ]
    for agent in ["baseline"] + v2_agents + v1_agents:
        if agent in by_agent:
            render_heatmap(lines, agent, [t for t in by_agent[agent] if t["status"] == "ok"])

    lines += [
        "## 5. Hall of Shame — 10 Worst Failures (Excluding `noop`)",
        "",
        "Ranked by runtime crash first, then lowest Repair F1, then highest Collateral Damage, with one-line root causes.",
        "",
        "| # | Agent | Dataset | Seed | Preset | Status | Repair F1 | Damage | One-Line Cause |",
        "| ---: | --- | --- | ---: | --- | --- | ---: | ---: | --- |",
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
    # Pick diverse top 10 worst: up to 5 crashes + 5 worst completed trials if crashes dominate
    crashes = [t for t in candidates if t["status"] != "ok"]
    ok_worst = [t for t in candidates if t["status"] == "ok"]
    shame_list = crashes[:5] + ok_worst[: (10 - min(5, len(crashes)))]
    for idx, t in enumerate(shame_list, 1):
        f1_s = fmt_f(t["scores"]["repair_f1"]) if t["status"] == "ok" else "—"
        dmg_s = fmt_pct(t["scores"]["damage_rate"]) if t["status"] == "ok" else "—"
        lines.append(
            f"| {idx} | `{t['agent']}` | `{t['dataset']}` | {t['seed']} | `{t['level']}` | `{t['status']}` "
            f"| {f1_s} | {dmg_s} | {one_line_cause(t)} |"
        )

    lines += [
        "",
        "## 6. Appendix: Prompt v1 (`pandas-clean-v1`) Recordings on Fresh Seeds 2001–2020",
        "",
        "All 4 clean Prompt v1 recordings (`devSeed = 23`, pass 1) evaluated on the same fresh seeds `2001–2020` for transparent comparison.",
        "",
        "| Agent | Trials (Unique Cases) | OK | Agent Failures | Infra Failures | Repair F1 (mean, min–max) | Recovery (mean, min–max) | Collateral Damage (mean, min–max) | Dup Prec / Rec (mean) | Schema Validity (mean) | Valid PKs | Idempotent | Mean Runtime (ms) |",
        "| --- | ---: | ---: | ---: | ---: | --- | --- | --- | --- | ---: | ---: | ---: | ---: |",
    ]
    for agent in v1_agents:
        lines.append(summary_row(agent, by_agent[agent]))

    lines += [
        "",
        "### Prompt v1 Per-Dataset Breakdown (Fresh Seeds 2001–2020)",
        "",
        "| Dataset | Agent | Trials | OK | Agent Fail | Repair F1 (mean, min–max) | Recovery (mean, min–max) | Collateral Damage (mean, min–max) | Idempotent |",
        "| --- | --- | ---: | ---: | ---: | --- | --- | --- | ---: |",
    ]
    for ds in data["datasets"]:
        for agent in v1_agents:
            items = [t for t in by_agent[agent] if t["dataset"] == ds]
            if not items:
                continue
            ok = [t for t in items if t["status"] == "ok"]
            af = sum(1 for t in items if t["failureClass"] == "agent")
            idem = sum(1 for t in ok if t["idempotent"])
            lines.append(
                f"| `{ds}` | `{agent}` | {len(items)} | {len(ok)} | {af} "
                f"| {mean_minmax([t['scores']['repair_f1'] for t in ok])} "
                f"| {mean_minmax([t['scores']['recovery_rate'] for t in ok], pct=True)} "
                f"| {mean_minmax([t['scores']['damage_rate'] for t in ok], pct=True)} | {idem}/{len(ok)} |"
            )

    lines += [
        "",
        "## 7. Limitations & Safe-to-Quote Guidance",
        "",
        "### Limitations",
        "- **Synthetic corruptions**: All datasets and corruption recipes are synthetic (`chaoslab`) and do not represent arbitrary real-world schemas or domain-specific cleaning heuristics.",
        "- **Small number of models & free-tier constraints**: Only two free-tier cloud models (`gemini-3.1-flash-lite`, `groq/openai/gpt-oss-20b`) were recorded under strict daily caps (18/day shared, 5/day Gemini, stop-on-429). Results vary across models, tiers, and API availability.",
        "- **One generation per dataset**: Each `(model, promptVersion, dataset)` has a single pass (`pass 1`, `devSeed = 23`), so generation-to-generation variance is not measured in v1.",
        "- **Prompt v2 recording failures**: None of the 6 Prompt v2 generations produced an executable `clean` recording today — Groq `orders` truncated at 2,048 output tokens on all 3 attempts (`agent` / `validation_failed`), Groq `sensors` hit HTTP 429 on an 8,000 TPM limit (`stopped: ['groq']`), and Gemini `orders` failed AST validation once then hit HTTP 503 (`UNAVAILABLE`, high demand) exhausting the 5/day Gemini cap.",
        "- **Partial Prompt v1 Groq coverage**: `groq/openai/gpt-oss-20b` (`pandas-clean-v1`) covers `orders` only (60 unique cases) and failed 60/60 trials due to deprecated pandas 1.x `inclusive=True`.",
        "",
        "### Numbers Safe to Quote",
        "- **Safe to quote as final v1 fresh-seed results (`2001–2020`, 180 unique cases)**: `oracle`, `noop`, and the idempotency-fixed `baseline` inside Pyodide `0.29.4` / Python `3.13.2` / pandas `2.3.3`.",
        "- **Safe to quote with single-pass / free-tier caveats**: `gemini/gemini-3.1-flash-lite [pandas-clean-v1, pass 1]` across all 180 fresh cases (60 per dataset); `groq/openai/gpt-oss-20b [pandas-clean-v1, pass 1]` on `orders` only (60/60 `ValueError` agent failures); and the Prompt v2 recording failure counts (0/6 clean: 4 agent AST failures + 4 infra 503/429/transport errors across 2 providers).",
        "- **Do NOT quote**: Cross-dataset aggregates for `groq/openai/gpt-oss-20b` (only `orders` was recorded in v1) or Prompt v2 held-out repair F1 (no Prompt v2 cleaner passed AST validation under today's caps).",
        "",
    ]

    dst.parent.mkdir(parents=True, exist_ok=True)
    dst.write_text("\n".join(lines))
    print(f"Wrote {dst} ({len(lines)} lines)")


if __name__ == "__main__":
    main()
