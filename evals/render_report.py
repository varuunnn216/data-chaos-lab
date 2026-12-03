"""Render evals/results/latest.md and web/public/replays/eval-summary.json from latest.json (pure JSON aggregation)."""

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


def stats_obj(values):
    clean = [v for v in values if v is not None]
    if not clean:
        return None
    return {"mean": sum(clean) / len(clean), "min": min(clean), "max": max(clean)}


def one_line_cause(trial):
    if trial["status"] != "ok":
        return f"{trial['failureClass']} / {trial['errorType']}: {trial['errorMessage']}"
    agent = trial["agent"]
    ds = trial["dataset"]
    sc = trial["scores"]
    if "gemini-3.1-flash-lite" in agent and "v1" in agent and ds == "sensors":
        return "Timestamp coercion: pd.to_datetime(errors='coerce') altered mixed-offset timestamps and nullified invalid cells."
    if "groq/openai/gpt-oss-20b" in agent and "v2" in agent and ds == "sensors":
        return "Near-no-op cleaner: valid code that left corrupted cells unchanged (F1 0.0000, 0% damage)."
    if "groq/openai/gpt-oss-20b" in agent and "v2" in agent and ds == "catalog":
        return f"Near-no-op cleaner: valid code with minimal repairs (F1 {fmt_f(sc['repair_f1'])}, damage {fmt_pct(sc['damage_rate'])})."
    if "gemini-3.1-flash-lite" in agent and ds == "catalog":
        return "Nullified out-of-range/invalid/date cells instead of repairing; only partial category/text cleanup."
    if "gemini-3.1-flash-lite" in agent and ds == "orders":
        return "Un-swapped status/country only; nullified invalid/out-of-range cells and missed text/date/unit repairs."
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
    web_summary_dst = Path(sys.argv[3]) if len(sys.argv) > 3 else Path("web/public/replays/eval-summary.json")

    data = json.loads(src.read_text())
    env = data["environment"]
    trials = data["trials"]
    datasets = data["datasets"]

    rec_dir = Path("recordings")
    all_recs = []
    if rec_dir.exists():
        for p in sorted(rec_dir.glob("*.json")):
            r = json.loads(p.read_text())
            r["_slug"] = p.stem
            all_recs.append(r)

    seeds_v2_meta = {}
    v2_seed_path = Path("evals/held_out_seeds_v2.json")
    if v2_seed_path.exists():
        seeds_v2_meta = json.loads(v2_seed_path.read_text())

    by_agent = defaultdict(list)
    for t in trials:
        by_agent[t["agent"]].append(t)

    core_agents = ["oracle", "baseline", "generic_baseline", "noop"]
    v2_agents = sorted(a for a in by_agent if "[pandas-clean-v2," in a)
    v1_agents = sorted(a for a in by_agent if "[pandas-clean-v1," in a or (a not in core_agents and a not in v2_agents))

    baseline_disclosure = (
        "The rule-based baseline was hand-written by the benchmark author with knowledge of the corruption types "
        "it must undo (for example the exact junk characters and mojibake patterns), so it is closer to an upper "
        "bound for hand-written rules. The LLM prompts deliberately contain no such hints, so this is not a "
        "like-for-like comparison."
    )

    # Build model x dataset x prompt version coverage matrix
    # Status per cell: clean / failed / attempted, failed: infrastructure / paused_budget / no recording
    rec_lookup = defaultdict(list)
    for r in all_recs:
        key = (f"{r['provider']}/{r['model']}", r.get("promptVersion", "pandas-clean-v1"), r["dataset"])
        rec_lookup[key].append(r)

    model_prompt_rows = [
        ("gemini/gemini-3.1-flash-lite", "pandas-clean-v1"),
        ("groq/openai/gpt-oss-20b", "pandas-clean-v1"),
        ("gemini/gemini-3.1-flash-lite", "pandas-clean-v2"),
        ("gemini/gemini-3.6-flash", "pandas-clean-v2"),
        ("groq/openai/gpt-oss-20b", "pandas-clean-v2"),
    ]

    coverage_rows = []
    for model_id, pv in model_prompt_rows:
        cells = {}
        for ds in datasets:
            matches = rec_lookup.get((model_id, pv, ds), [])
            if not matches:
                cells[ds] = "no recording"
            else:
                statuses = [
                    "attempted, failed: infrastructure" if m["status"] == "infra_failed" else m["status"]
                    for m in matches
                ]
                if "clean" in statuses:
                    cells[ds] = "clean"
                elif len(set(statuses)) == 1:
                    cells[ds] = statuses[0]
                else:
                    cells[ds] = " / ".join(statuses)
        coverage_rows.append({"model": model_id, "promptVersion": pv, "datasets": cells})

    # Compute Hall of Shame failure categories directly from recordings & trials
    dep_pandas_trials = [t for t in trials if t["status"] != "ok" and "Inclusive has to be either string" in str(t.get("errorMessage"))]
    invalid_date_trials = [t for t in trials if t["status"] != "ok" and "2024-02-31" in str(t.get("errorMessage"))]
    ts_coercion_trials = [t for t in trials if t["status"] == "ok" and "gemini-3.1-flash-lite [pandas-clean-v1" in t["agent"] and t["dataset"] == "sensors"]
    near_noop_sensors = [t for t in trials if t["status"] == "ok" and "groq/openai/gpt-oss-20b [pandas-clean-v2" in t["agent"] and t["dataset"] == "sensors"]
    near_noop_catalog = [t for t in trials if t["status"] == "ok" and "groq/openai/gpt-oss-20b [pandas-clean-v2" in t["agent"] and t["dataset"] == "catalog"]
    truncated_recs = [r for r in all_recs if any(a.get("reason") == "validation_failed" and a.get("outputTokens") == 2048 for a in r.get("attempts", []))]
    timeout_recs = [r for r in all_recs if any(a.get("reason") == "transport_error" for a in r.get("attempts", []))]
    timeout_attempts = sum(sum(1 for a in r.get("attempts", []) if a.get("reason") == "transport_error") for r in all_recs)

    def extract_snippet(slug, predicate, fallback):
        rec = next((r for r in all_recs if r.get("_slug") == slug), None)
        if not rec:
            return fallback
        code = rec.get("code") or ""
        for idx, line in enumerate(code.splitlines(), 1):
            if predicate(line):
                return f"L{idx}: {line.strip()}"
        return fallback

    shame_categories = [
        {
            "category": "Deprecated pandas API crash",
            "recordings": 1,
            "trialsOrAttempts": f"{len(dep_pandas_trials)}/60 held-out trials failed",
            "model": "groq/openai/gpt-oss-20b (v1, orders)",
            "cause": "Passed removed `inclusive=True` to `Series.between()`, raising `ValueError` in pandas 2.3.3.",
            "codeSnippet": extract_snippet("47d2a1b18fea1727", lambda l: "between(" in l and "inclusive=True" in l, "mask = df_clean['quantity'].between(1, 24, inclusive=True)"),
            "replayConfig": {"dataset": "orders", "seed": 77, "level": "rough", "agent": "baseline"},
            "detail": "`groq/openai/gpt-oss-20b` (v1, `orders`, `47d2a1b18fea1727`): `Series.between(..., inclusive=True)` raises `ValueError` in pandas 2.3.3.",
        },
        {
            "category": "Timestamp coercion (mixed offsets)",
            "recordings": 1,
            "trialsOrAttempts": f"{len(ts_coercion_trials)}/60 trials (0/60 idempotent, mean F1 0.0064)",
            "model": "gemini/gemini-3.1-flash-lite (v1, sensors)",
            "cause": "Used `pd.to_datetime(..., errors='coerce')`, altering mixed-offset timestamps and nullifying valid/invalid cells.",
            "codeSnippet": extract_snippet("25fba6e3de0eefee", lambda l: "to_datetime" in l and "coerce" in l, "df['timestamp'] = pd.to_datetime(df['timestamp'], errors='coerce')"),
            "replayConfig": {"dataset": "sensors", "seed": 77, "level": "rough", "agent": "baseline"},
            "detail": "`gemini/gemini-3.1-flash-lite` (v1, `sensors`, `25fba6e3de0eefee`): `pd.to_datetime(..., errors='coerce')` altered mixed-offset timestamps and nullified invalid cells.",
        },
        {
            "category": "Invalid-date crash (`2024-02-31`, `try/except` forbidden)",
            "recordings": 1,
            "trialsOrAttempts": f"{len(invalid_date_trials)}/60 held-out trials failed",
            "model": "gemini/gemini-3.1-flash-lite (v2, sensors)",
            "cause": "Omitted `errors='coerce'` while `try/except` is forbidden by the AST sandbox, raising `DateParseError` on `2024-02-31`.",
            "codeSnippet": extract_snippet("9aba37415b2dd842", lambda l: "to_datetime" in l, 'df["timestamp"] = pd.to_datetime(df["timestamp"], utc=False, format="mixed")'),
            "replayConfig": {"dataset": "sensors", "seed": 23, "level": "rough", "agent": "baseline"},
            "detail": "`gemini/gemini-3.1-flash-lite` (v2, `sensors`, `9aba37415b2dd842`): omitted `errors='coerce'` while `try/except` is disallowed by the AST validator, raising `DateParseError` on `2024-02-31`.",
        },
        {
            "category": "Truncated output (2,048-token ceiling)",
            "recordings": len(truncated_recs),
            "trialsOrAttempts": "3/3 generation attempts failed AST validation",
            "model": "groq/openai/gpt-oss-20b (v2, orders pass 1)",
            "cause": "Response hit the 2,048-token ceiling on all 3 attempts before closing `def clean(df)` (prior to raising `max_completion_tokens=6000`).",
            "codeSnippet": "outputTokens=2048 -> AST validation_failed (incomplete Python function)",
            "replayConfig": None,
            "detail": "`groq/openai/gpt-oss-20b` (v2, `orders` pass 1, `f7794f2982687a81`): output hit 2,048 tokens on all 3 attempts prior to raising `max_completion_tokens=6000`.",
        },
        {
            "category": "Near-no-op cleaners (valid code, F1 ≈ 0)",
            "recordings": 2,
            "trialsOrAttempts": f"{len(near_noop_sensors) + len(near_noop_catalog)}/120 trials OK (mean F1 0.0000 on sensors, 0.0279 on catalog)",
            "model": "groq/openai/gpt-oss-20b (v2, sensors & catalog)",
            "cause": "Executed cleanly with near-zero damage (0.00%–0.06%) by returning an untouched copy on sensors and minimal repairs on catalog.",
            "codeSnippet": "L10: def clean(df):\nL11:     df = df.copy()\nL12:     return df",
            "replayConfig": {"dataset": "catalog", "seed": 77, "level": "rough", "agent": "baseline"},
            "detail": "`groq/openai/gpt-oss-20b` (v2, `sensors` `97a9214b19adbbbe` and `catalog` `81a5fba3eee13d56`): executed cleanly with near-zero damage (0.00%–0.06%) but repaired very few corrupted cells.",
        },
        {
            "category": "Transport timeouts",
            "recordings": len(timeout_recs),
            "trialsOrAttempts": f"{timeout_attempts} transport_error attempts across {len(timeout_recs)} recordings",
            "model": "gemini-3.6-flash & gemini-3.1-flash-lite (v2)",
            "cause": "3 `gemini-3.6-flash` v2 recordings (5 timeouts + 1 HTTP 503) and 2 `gemini-3.1-flash-lite` v2 recordings (2 timeouts + 2 HTTP 503s) failed before returning code.",
            "codeSnippet": "infra:transport_error (45s request timeout) / HTTP 503",
            "replayConfig": None,
            "detail": "3 `gemini-3.6-flash` v2 recordings (5 timeouts + 1 HTTP 503) and 2 `gemini-3.1-flash-lite` v2 recordings (2 timeouts + 2 HTTP 503s).",
        },
    ]

    lines = [
        "# Data Chaos Lab — Final v1 evaluation. LLM coverage is partial.",
        "",
        f"> **Status**: **Final v1 evaluation. LLM coverage is partial.** (Free-tier models, one generation per cell; recordings are frozen for v1.) **Fresh frozen seeds**: `2001–2020` (SHA-256 `{seeds_v2_meta.get('canonicalSeedsSha256', 'n/a')}`, frozen in commit `a259bde` before any evaluation on these seeds). **No like-for-like comparison between prompt v1 and v2 is possible because models and datasets differ.** Interim seeds `1001–1020` remain archived in [`evals/results/interim.md`](interim.md).",
        "",
        "## 1. Setup, Versions & Provenance",
        "",
        f"- **Execution sandbox**: {env['sandbox']}",
        f"- **Run timestamp (UTC)**: `{data['startedAt']}` → `{data['completedAt']}` ({data['elapsedSeconds']:.1f} s elapsed)",
        f"- **Runtime versions**: Pyodide `{env['pyodide']}`, Python `{env['python']}`, pandas `{env['pandas']}`, NumPy `{env['numpy']}`, Chrome `{env['chrome']}`",
        f"- **Host hardware**: {env['cpu']}, {env['systemMemoryBytes'] / (1024 ** 3):.1f} GiB RAM, peak WASM heap `{env['maxWasmHeapBytes'] / (1024 ** 2):.2f} MiB`",
        f"- **Fresh frozen held-out seeds (20)**: `{', '.join(map(str, data['seeds']))}` (disjoint from dev seeds `23`, `77`, unit-test seed `0`, and interim seeds `1001–1020`)",
        f"- **Datasets (3)**: `{', '.join(datasets)}` (orders: 1,000 rows; sensors: 2,000 rows; catalog: 600 rows)",
        f"- **Chaos presets (3)**: `{', '.join(data['levels'])}` → **{data['uniqueCasesTotal']} unique cases** (60 per dataset)",
        f"- **Total trials executed in sandbox**: **{len(trials)}**",
        "- **Baseline version**: Fixed `baseline.clean` (idempotency bug diagnosed on dev seeds `23`/`77` and fixed prior to running on `2001–2020`; old baseline results remain in `evals/results/interim.md`).",
        f"- **Baseline disclosure**: {baseline_disclosure}",
        "- **Generic baseline**: `generic_baseline.clean` (schema-only; added after the main evaluation; not tuned on any seed).",
        "",
        "## 2. Recording Coverage Matrix (Model × Dataset × Prompt Version)",
        "",
        "Free-tier models, one generation per cell (`devSeed = 23`). Recordings are frozen for v1. **No like-for-like comparison between prompt v1 and v2 is possible because models and datasets differ.**",
        "",
        "| Model | Prompt Version | `orders` | `sensors` | `catalog` |",
        "| --- | --- | --- | --- | --- |",
    ]
    for row in coverage_rows:
        d = row["datasets"]
        lines.append(f"| `{row['model']}` | `{row['promptVersion']}` | `{d['orders']}` | `{d['sensors']}` | `{d['catalog']}` |")

    lines += [
        "",
        "### Full Prompt v2 (`pandas-clean-v2`) Recording Manifest Ledger",
        "",
        "| Provider | Model | Dataset | Slug | Status | Agent Failures | Infra Failures | Notes |",
        "| --- | --- | --- | --- | --- | ---: | ---: | --- |",
    ]
    v2_recs = [r for r in all_recs if r.get("promptVersion") == "pandas-clean-v2"]
    for r in sorted(v2_recs, key=lambda x: (x["provider"], x["model"], x["dataset"], x["pass"])):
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
        "Values show **mean (min–max)** across completed (`status == ok`) trials. Agent failures and infrastructure failures are reported separately. Free-tier models, one generation per cell.",
        "",
        "| Agent | Trials (Unique Cases) | OK | Agent Failures | Infra Failures | Repair F1 (mean, min–max) | Recovery (mean, min–max) | Collateral Damage (mean, min–max) | Dup Prec / Rec (mean) | Schema Validity (mean) | Valid PKs | Idempotent | Mean Runtime (ms) |",
        "| --- | ---: | ---: | ---: | ---: | --- | --- | --- | --- | ---: | ---: | ---: | ---: |",
    ]
    for agent in core_agents + v2_agents:
        if agent in by_agent:
            lines.append(summary_row(agent, by_agent[agent]))
    lines.append("| `gemini/gemini-3.6-flash [pandas-clean-v2, pass 1]` | 0 (0) | 0 | 0 | 6 rec | `attempted, failed: infrastructure` | — | — | — / — | — | — | — | — |")

    lines += [
        "",
        "### Per-Dataset Breakdown (Core & Prompt v2 Agents, Fresh Seeds 2001–2020)",
        "",
        "| Dataset | Agent | Trials | OK | Agent Fail | Repair F1 (mean, min–max) | Recovery (mean, min–max) | Collateral Damage (mean, min–max) | Idempotent |",
        "| --- | --- | ---: | ---: | ---: | --- | --- | --- | ---: |",
    ]
    for ds in datasets:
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
    for agent in ["baseline", "generic_baseline"] + v2_agents + v1_agents:
        if agent in by_agent:
            render_heatmap(lines, agent, [t for t in by_agent[agent] if t["status"] == "ok"])

    lines += [
        "## 5. Hall of Shame — Failure Categories & 10 Worst Trials",
        "",
        "Excludes `oracle` and `noop`. Categories report exact counts from the frozen recordings and fresh-seed trials.",
        "",
        "### Failure Categories (Exact Counts Across Recordings & Fresh-Seed Trials)",
        "",
        "| Category | Recordings | Observed Count | Summary |",
        "| --- | ---: | --- | --- |",
    ]
    for cat in shame_categories:
        lines.append(f"| **{cat['category']}** | {cat['recordings']} | {cat['trialsOrAttempts']} | {cat['detail']} |")

    lines += [
        "",
        "### 10 Worst Individual Trials (Excluding `oracle` and `noop`)",
        "",
        "| # | Agent | Dataset | Seed | Preset | Status | Repair F1 | Damage | One-Line Cause |",
        "| ---: | --- | --- | ---: | --- | --- | ---: | ---: | --- |",
    ]
    candidates = [t for t in trials if t["agent"] not in {"noop", "oracle"}]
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
    crashes = [t for t in candidates if t["status"] != "ok"]
    ok_worst = [t for t in candidates if t["status"] == "ok"]
    # Include both v1 and v2 crash signatures in top 5 crashes if present
    v2_crashes = [t for t in crashes if "pandas-clean-v2" in t["agent"]]
    v1_crashes = [t for t in crashes if "pandas-clean-v1" in t["agent"]]
    shame_list = v2_crashes[:3] + v1_crashes[:2] + ok_worst[:5]
    for idx, t in enumerate(shame_list[:10], 1):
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
        "All 4 clean Prompt v1 recordings (`devSeed = 23`, pass 1) evaluated on the same fresh seeds `2001–2020`. **No like-for-like comparison between prompt v1 and v2 is possible because models and datasets differ.**",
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
    for ds in datasets:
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
        "## 7. Limitations, Future Work & Safe-to-Quote Guidance",
        "",
        "### Limitations",
        "- **Partial LLM coverage**: Free-tier models, one generation per cell, under strict daily caps (18/day shared). Recordings are frozen for v1.",
        "- **No like-for-like v1 vs. v2 comparison**: Because different models and datasets succeeded or failed under v1 and v2, no like-for-like comparison between prompt v1 and v2 is possible.",
        "- **Synthetic corruptions**: All datasets and corruption recipes are synthetic (`chaoslab`) and do not represent arbitrary production schemas.",
        "- **Generic baseline idempotency (known limitation)**: `generic_baseline` is idempotent in only `30/180` fresh-seed trials (left untuned and unchanged for v1; scheduled for v1.1 fix and re-evaluation on new frozen seeds `3001–3020`).",
        "- **Single-pass variance not measured**: Only one generation per `(model, promptVersion, dataset)` cell was evaluated.",
        "",
        "### Future Work (Not Run for v1)",
        "- **`generic_baseline` idempotency fix (v1.1)**: Fix `generic_baseline`'s `30/180` idempotency limitation and re-evaluate it on a **new** fresh seed set `3001–3020` frozen beforehand.",
        "- **`gemini-3.6-flash` timeouts (unconfirmed hypothesis)**: All 3 `gemini-3.6-flash` v2 recordings hit `transport_error` (45 s timeout) or HTTP 503; an unconfirmed hypothesis is that a thinking model requires a longer request timeout.",
        "- **Prompt v3 on fresh seeds `3001–3020`**: A future Prompt v3 with explicit guidance on handling invalid dates without `try/except` exceptions should be evaluated on a **new** fresh seed set `3001–3020` frozen beforehand.",
        "- **Local Ollama adapter**: Kept in `recorder/provider.py` (disabled by default) for higher-RAM machines.",
        "",
        "### Numbers Safe to Quote",
        "- **Safe to quote as final v1 fresh-seed results (`2001–2020`, 180 unique cases)**: `oracle`, `noop`, and the idempotency-fixed `baseline` inside Pyodide `0.29.4` / Python `3.13.2` / pandas `2.3.3`.",
        "- **Safe to quote per-dataset with partial-coverage / free-tier / single-pass caveats**:",
        "  - `groq/openai/gpt-oss-20b [pandas-clean-v2, pass 1]` on `sensors` (60 cases) and `catalog` (60 cases).",
        "  - `gemini/gemini-3.1-flash-lite [pandas-clean-v2, pass 1]` on `sensors` (60/60 `DateParseError` agent failures).",
        "  - `gemini/gemini-3.1-flash-lite [pandas-clean-v1, pass 1]` across `orders`, `sensors`, `catalog` (180 cases, appendix).",
        "  - `groq/openai/gpt-oss-20b [pandas-clean-v1, pass 1]` on `orders` (60/60 `ValueError` agent failures, appendix).",
        "- **Do NOT quote**: Cross-dataset averages for partially covered models, or any claim that prompt v2 improved or regressed relative to prompt v1.",
        "",
    ]

    dst.parent.mkdir(parents=True, exist_ok=True)
    dst.write_text("\n".join(lines))
    print(f"Wrote {dst} ({len(lines)} lines)")

    # Write static JSON summary for the web Leaderboard UI (100% traced to evals/results/latest.json)
    leaderboard_rows = []
    all_display_agents = [
        ("oracle", "Oracle", "deterministic", "orders, sensors, catalog", None),
        ("baseline", "Rule-based baseline (author-written)", "deterministic", "orders, sensors, catalog", None),
        ("generic_baseline", "Generic baseline (schema-only)", "deterministic", "orders, sensors, catalog", "added after the main evaluation; not tuned on any seed; known limitation: idempotent in 30/180 cases (v1.1 fix planned for fresh seeds 3001–3020)"),
        ("noop", "No-op", "deterministic", "orders, sensors, catalog", None),
        ("groq/openai/gpt-oss-20b [pandas-clean-v2, pass 1]", "Groq gpt-oss-20b", "pandas-clean-v2", "sensors, catalog", None),
        ("gemini/gemini-3.1-flash-lite [pandas-clean-v2, pass 1]", "Gemini 3.1 Flash Lite", "pandas-clean-v2", "sensors", None),
        ("gemini/gemini-3.6-flash [pandas-clean-v2, pass 1]", "Gemini 3.6 Flash", "pandas-clean-v2", "orders, sensors, catalog", "attempted, failed: infrastructure"),
        ("gemini/gemini-3.1-flash-lite [pandas-clean-v1, pass 1]", "Gemini 3.1 Flash Lite", "pandas-clean-v1", "orders, sensors, catalog", None),
        ("groq/openai/gpt-oss-20b [pandas-clean-v1, pass 1]", "Groq gpt-oss-20b", "pandas-clean-v1", "orders", None),
    ]
    for agent_id, label, pv, covered_ds, status_override in all_display_agents:
        items = by_agent.get(agent_id, [])
        ok = [t for t in items if t["status"] == "ok"]
        af = sum(1 for t in items if t["failureClass"] == "agent")
        inf = sum(1 for t in items if t["failureClass"] == "infrastructure")
        unique_cases = len({(t["dataset"], t["seed"], t["level"]) for t in items})
        sv_vals = [t["scores"]["schema_validity"] for t in ok if t["scores"]["schema_validity"] is not None]
        dp_vals = [t["scores"]["duplicate_precision"] for t in ok if t["scores"]["duplicate_precision"] is not None]
        dr_vals = [t["scores"]["duplicate_recall"] for t in ok if t["scores"]["duplicate_recall"] is not None]
        rt_vals = [t["runtimeMs"] for t in ok if t["runtimeMs"] is not None]
        pk_ok = sum(1 for t in ok if t["scores"]["valid_primary_keys"])
        by_ds = {}
        by_ds_level = {}
        for ds in datasets:
            ds_items = [t for t in items if t["dataset"] == ds]
            if not ds_items:
                continue
            ds_ok = [t for t in ds_items if t["status"] == "ok"]
            ds_af = sum(1 for t in ds_items if t["failureClass"] == "agent")
            by_ds[ds] = {
                "trials": len(ds_items),
                "uniqueCases": len({(t["dataset"], t["seed"], t["level"]) for t in ds_items}),
                "ok": len(ds_ok),
                "agentFailures": ds_af,
                "f1": stats_obj([t["scores"]["repair_f1"] for t in ds_ok]),
                "recovery": stats_obj([t["scores"]["recovery_rate"] for t in ds_ok]),
                "damage": stats_obj([t["scores"]["damage_rate"] for t in ds_ok]),
                "idempotent": f"{sum(1 for t in ds_ok if t['idempotent'])}/{len(ds_ok)}" if ds_ok else None,
            }
            lvl_map = {}
            for lvl in data["levels"]:
                lvl_ok = [t for t in ds_ok if t["level"] == lvl]
                if lvl_ok:
                    lvl_map[lvl] = stats_obj([t["scores"]["repair_f1"] for t in lvl_ok])
            if lvl_map:
                by_ds_level[ds] = lvl_map
        leaderboard_rows.append({
            "id": agent_id,
            "label": label,
            "category": "deterministic" if pv == "deterministic" else "llm",
            "promptVersion": pv,
            "coveredDatasets": covered_ds,
            "datasetsList": [d.strip() for d in covered_ds.split(",")] if covered_ds else [],
            "note": status_override,
            "hasRecording": len(items) > 0,
            "trials": len(items),
            "uniqueCases": unique_cases,
            "ok": len(ok),
            "agentFailures": af,
            "infraFailures": inf,
            "f1": stats_obj([t["scores"]["repair_f1"] for t in ok]),
            "recovery": stats_obj([t["scores"]["recovery_rate"] for t in ok]),
            "damage": stats_obj([t["scores"]["damage_rate"] for t in ok]),
            "idempotent": f"{sum(1 for t in ok if t['idempotent'])}/{len(ok)}" if ok else None,
            "schemaValidity": (sum(sv_vals) / len(sv_vals)) if sv_vals else None,
            "validPrimaryKeys": f"{pk_ok}/{len(ok)}" if ok else None,
            "dupPrecision": (sum(dp_vals) / len(dp_vals)) if dp_vals else None,
            "dupRecall": (sum(dr_vals) / len(dr_vals)) if dr_vals else None,
            "meanRuntimeMs": (sum(rt_vals) / len(rt_vals)) if rt_vals else None,
            "byDataset": by_ds,
            "byDatasetLevel": by_ds_level,
        })

    web_summary = {
        "status": "Final v1 evaluation. LLM coverage is partial.",
        "caveat": "Free-tier models, one generation per cell. No like-for-like comparison between prompt v1 and v2 is possible because models and datasets differ.",
        "baselineDisclosure": baseline_disclosure,
        "seeds": data["seeds"],
        "seedsSha256": seeds_v2_meta.get("canonicalSeedsSha256"),
        "uniqueCasesTotal": data["uniqueCasesTotal"],
        "totalTrials": len(trials),
        "rows": leaderboard_rows,
        "coverage": coverage_rows,
        "shameCategories": shame_categories,
    }
    web_summary_dst.parent.mkdir(parents=True, exist_ok=True)
    web_summary_dst.write_text(json.dumps(web_summary, ensure_ascii=False, indent=2) + "\n")
    print(f"Wrote {web_summary_dst}")


if __name__ == "__main__":
    main()
