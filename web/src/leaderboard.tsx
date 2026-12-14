import { Fragment, useEffect, useMemo, useState } from "react";
import { InlineCode, SpotlightCard } from "./bits";
import {
  agents, coveragePillClass, datasets, evalRowState, filterAndSortEvalRows, formatDurationMs,
  labels, percent, replayKey, resolveEvalMetrics, route, shortStatusBadge, summarize,
} from "./model";
import type { Dataset, EvalRow, EvalSortKey, EvalSummary, ReplayIndex, StatBounds } from "./model";

function F1Whisker({ stat, isLlm }: { stat: StatBounds | null; isLlm: boolean }) {
  if (!stat) return <span>—</span>;
  const meanPct = Math.max(0, Math.min(100, stat.mean * 100));
  const minPct = Math.max(0, Math.min(100, stat.min * 100));
  const maxPct = Math.max(0, Math.min(100, stat.max * 100));
  return (
    <div className="f1-cell">
      <div className="f1-num">
        <strong>{percent(stat.mean)}</strong>
        <small>{percent(stat.min)}–{percent(stat.max)}</small>
      </div>
      <div className="whisker-track" aria-hidden="true" title={`Mean ${percent(stat.mean)} (range ${percent(stat.min)}–${percent(stat.max)})`}>
        <span className={`whisker-bar${isLlm ? " is-llm" : ""}`} style={{ width: `${meanPct}%` }} />
        <span className="whisker-range" style={{ left: `${minPct}%`, width: `${Math.max(1.5, maxPct - minPct)}%` }} />
        <span className="whisker-cap" style={{ left: `${minPct}%` }} />
        <span className="whisker-cap" style={{ left: `${maxPct}%` }} />
      </div>
    </div>
  );
}

export function Leaderboard({ index, evalSummary }: { index: ReplayIndex; evalSummary?: EvalSummary }) {
  const [categoryFilter, setCategoryFilter] = useState<"all" | "deterministic" | "llm">("all");
  const [datasetFilter, setDatasetFilter] = useState<Dataset | "all">("all");
  const [promptFilter, setPromptFilter] = useState<"all" | "deterministic" | "pandas-clean-v2" | "pandas-clean-v1">("all");
  const [sortKey, setSortKey] = useState<EvalSortKey>("f1");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [mdCopied, setMdCopied] = useState(false);

  useEffect(() => {
    if (!expandedId) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setExpandedId(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [expandedId]);

  const groups = useMemo(() => summarize(index.runs), [index.runs]);
  const nonTrivialReplays = useMemo(
    () => index.runs.filter((run) => run.config.agent !== "oracle" && run.config.agent !== "noop"),
    [index.runs],
  );
  const worst = useMemo(
    () => [...nonTrivialReplays].sort((a, b) => a.scores.repair_f1 - b.scores.repair_f1).slice(0, 3),
    [nonTrivialReplays],
  );
  const damage = useMemo(
    () => [...nonTrivialReplays].filter((run) => run.scores.damaged_cells > 0).sort((a, b) => b.scores.damaged_cells - a.scores.damaged_cells).slice(0, 3),
    [nonTrivialReplays],
  );

  const filteredRows = useMemo(() => {
    if (!evalSummary) return [];
    return filterAndSortEvalRows(evalSummary.rows, categoryFilter, datasetFilter, promptFilter, sortKey, sortDir);
  }, [evalSummary, categoryFilter, datasetFilter, promptFilter, sortKey, sortDir]);

  const toggleSort = (key: EvalSortKey) => {
    if (sortKey === key) setSortDir((d) => (d === "desc" ? "asc" : "desc"));
    else {
      setSortKey(key);
      setSortDir(key === "label" ? "asc" : "desc");
    }
  };

  const sortIndicator = (key: EvalSortKey) => (sortKey === key ? (sortDir === "desc" ? " ↓" : " ↑") : "");
  const ariaSortFor = (key: EvalSortKey): "ascending" | "descending" | "none" =>
    sortKey === key ? (sortDir === "asc" ? "ascending" : "descending") : "none";

  const fmtRange = (stat: StatBounds | null) =>
    stat ? <>{percent(stat.mean)}<small>{percent(stat.min)}–{percent(stat.max)}</small></> : "—";

  const exportLeaderboardCsv = () => {
    const header = ["agent", "prompt_version", "datasets", "trials", "ok", "agent_failures", "f1_mean", "recovery_mean", "damage_mean", "idempotent"].join(",");
    const lines = filteredRows.map((row) => {
      const m = resolveEvalMetrics(row, datasetFilter);
      const cols = [
        `"${row.label.replace(/"/g, '""')}"`,
        row.promptVersion,
        `"${(row.coveredDatasets ?? "").replace(/"/g, '""')}"`,
        m.trials,
        m.ok,
        m.agentFailures,
        m.f1 ? m.f1.mean.toFixed(4) : "",
        m.recovery ? m.recovery.mean.toFixed(4) : "",
        m.damage ? m.damage.mean.toFixed(4) : "",
        m.idempotent ?? "",
      ];
      return cols.join(",");
    });
    const url = URL.createObjectURL(new Blob([[header, ...lines].join("\n") + "\n"], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `chaoslab-leaderboard-${datasetFilter}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const copyLeaderboardMarkdown = () => {
    const header = "| Agent | Prompt | Cell Repair F1 | Recovery | Damage | Idempotent |";
    const sep = "| --- | --- | ---: | ---: | ---: | ---: |";
    const lines = filteredRows.map((row) => {
      const m = resolveEvalMetrics(row, datasetFilter);
      return `| ${row.label} | \`${row.promptVersion}\` | ${percent(m.f1?.mean ?? null)} | ${percent(m.recovery?.mean ?? null)} | ${percent(m.damage?.mean ?? null)} | ${m.idempotent ?? "—"} |`;
    });
    navigator.clipboard?.writeText([header, sep, ...lines].join("\n") + "\n").then(() => {
      setMdCopied(true);
      setTimeout(() => setMdCopied(false), 1800);
    }).catch(() => {});
  };

  const renderStatusCell = (row: EvalRow, metrics: ReturnType<typeof resolveEvalMetrics>) => {
    const infraOnly = !row.hasRecording && row.note === "attempted, failed: infrastructure";
    if (infraOnly) {
      const badge = shortStatusBadge(row.note!);
      return <span className="pill pill-warn" title={badge.full}>{badge.label}</span>;
    }
    const state = evalRowState({ hasRecording: row.hasRecording, ok: metrics.ok, agentFailures: metrics.agentFailures });
    if (state === "no recording") {
      return <span className="pill pill-none" title="No recording exists for this filter">no recording</span>;
    }
    if (state === "agent failed") {
      return <span className="pill pill-fail" title={`${metrics.agentFailures} of ${metrics.trials} trials failed`}>all failed ({metrics.agentFailures})</span>;
    }
    return <span className="idem-cell" title={`Idempotent in ${metrics.idempotent ?? "—"} completed trials`}>{metrics.idempotent ?? "—"}</span>;
  };

  return <>
    <div className="page-heading">
      <span className="page-eyebrow">Held-Out &amp; Replay Results</span>
      <h1 className="blur-reveal">Leaderboard</h1>
      <p className="blur-reveal-delay">Final v1 evaluation. LLM coverage is partial. Free-tier models, one generation per cell.</p>
    </div>

    {evalSummary && <>
      <div className="notice compact-disclosure">
        <p className="disclosure-summary">
          <strong>{evalSummary.status}</strong> Author baseline is <strong>not like-for-like</strong> with LLMs; <code>generic_baseline</code> is idempotent in <strong>30/180</strong> cases (v1.1 fix on <code>3001–3020</code>).{" "}
          <a href="#methodology">Read full limits →</a>
        </p>
        <details className="disclosure-expand">
          <summary>How to read this page</summary>
          <div className="disclosure-body">
            <p><strong>Scope:</strong> Fresh frozen seeds <code>2001–2020</code> ({evalSummary.uniqueCasesTotal} unique cases, {evalSummary.totalTrials.toLocaleString("en")} Pyodide sandbox trials). {evalSummary.caveat}</p>
            <p><strong>Baseline disclosure:</strong> {evalSummary.baselineDisclosure}</p>
            <p><strong>Generic baseline known limitation:</strong> <code>generic_baseline</code> (added after the main evaluation; not tuned on any seed) is idempotent in only 30 of 180 fresh-seed cases. It is left unchanged for v1 and scheduled for a v1.1 fix and re-evaluation on new frozen seeds <code>3001–3020</code>.</p>
          </div>
        </details>
      </div>

      <SpotlightCard as="section" className="panel result-table">
        <div className="section-bar">
          <div>
            <h2>Held-out evaluation (seeds 2001–2020)</h2>
            <p className="sub-caption">Precomputed from frozen v1 Pyodide evaluation (<code>evals/results/latest.json</code>). Click any row's Details button for schema validity, runtime, and failure counts.</p>
          </div>
          <div className="accent-legend" aria-label="Agent type color key">
            <span className="dot-det"><i /> Deterministic</span>
            <span className="dot-llm"><i /> LLM (free-tier)</span>
          </div>
        </div>

        <div className="filter-bar">
          <div className="chip-group" role="group" aria-label="Filter by agent type">
            {(["all", "deterministic", "llm"] as const).map((cat) => (
              <button key={cat} type="button" aria-pressed={categoryFilter === cat} className={`chip${categoryFilter === cat ? " active" : ""}${cat === "llm" ? " chip-llm" : ""}`} onClick={() => setCategoryFilter(cat)}>
                {cat === "all" ? "All agents" : cat === "deterministic" ? "Deterministic" : "LLM"}
              </button>
            ))}
          </div>
          <div className="chip-group" role="group" aria-label="Filter by dataset">
            {(["all", "orders", "sensors", "catalog"] as const).map((ds) => (
              <button key={ds} type="button" aria-pressed={datasetFilter === ds} className={`chip${datasetFilter === ds ? " active" : ""}`} onClick={() => setDatasetFilter(ds)}>
                {ds === "all" ? "All datasets" : datasets[ds].name}
              </button>
            ))}
          </div>
          <div className="chip-group" role="group" aria-label="Filter by prompt version">
            {([
              ["all", "All prompts"],
              ["deterministic", "Deterministic"],
              ["pandas-clean-v2", "Prompt v2"],
              ["pandas-clean-v1", "Prompt v1"],
            ] as const).map(([val, label]) => (
              <button key={val} type="button" aria-pressed={promptFilter === val} className={`chip${promptFilter === val ? " active" : ""}`} onClick={() => setPromptFilter(val)}>
                {label}
              </button>
            ))}
          </div>
          {(categoryFilter !== "all" || datasetFilter !== "all" || promptFilter !== "all") && (
            <button type="button" className="chip" onClick={() => {
              setCategoryFilter("all");
              setDatasetFilter("all");
              setPromptFilter("all");
            }}>Reset filters</button>
          )}
          <span className="filter-count" role="status" aria-live="polite">
            Showing {filteredRows.length} of {evalSummary.rows.length} rows
          </span>
          <button type="button" className="chip" disabled={filteredRows.length === 0} onClick={exportLeaderboardCsv}>Export CSV</button>
          <button type="button" className="chip" disabled={filteredRows.length === 0} onClick={copyLeaderboardMarkdown}>{mdCopied ? "Copied MD" : "Copy Markdown"}</button>
        </div>

        <div className="table-fit" aria-label="Held-out evaluation table">
          <table className="lb-table responsive-cards">
            <thead>
              <tr>
                <th aria-sort={ariaSortFor("label")}><button type="button" className="sort-btn" onClick={() => toggleSort("label")}>Agent{sortIndicator("label")}</button></th>
                <th>Prompt</th>
                <th aria-sort={ariaSortFor("f1")}><button type="button" className="sort-btn" onClick={() => toggleSort("f1")}>Cell Repair F1{sortIndicator("f1")}</button></th>
                <th aria-sort={ariaSortFor("recovery")}><button type="button" className="sort-btn" onClick={() => toggleSort("recovery")}>Recovery{sortIndicator("recovery")}</button></th>
                <th aria-sort={ariaSortFor("damage")}><button type="button" className="sort-btn" onClick={() => toggleSort("damage")}>Damage{sortIndicator("damage")}</button></th>
                <th>Idempotent / Status</th>
                <th className="col-action"><span className="sr-only">Details</span></th>
              </tr>
            </thead>
            <tbody>
              {filteredRows.map((row) => {
                const isLlm = (row.category ?? (row.promptVersion === "deterministic" ? "deterministic" : "llm")) === "llm";
                const metrics = resolveEvalMetrics(row, datasetFilter);
                const isOpen = expandedId === row.id;
                const promptShort = row.promptVersion === "pandas-clean-v2" ? "v2" : row.promptVersion === "pandas-clean-v1" ? "v1" : "det";
                return (
                  <Fragment key={row.id}>
                    <tr className={`lb-row${isLlm ? " row-llm" : " row-det"}${isOpen ? " is-expanded" : ""}`}>
                      <th scope="row" data-label="Agent">
                        <div className="agent-title">
                          <span className={`agent-dot ${isLlm ? "is-llm" : "is-det"}`} aria-hidden="true" />
                          <span>{row.label}</span>
                          {row.id === "baseline" && <span className="pill pill-warn" title={evalSummary.baselineDisclosure}>not like-for-like</span>}
                        </div>
                        {row.coveredDatasets && <small>Datasets: {row.coveredDatasets}</small>}
                      </th>
                      <td data-label="Prompt"><code title={row.promptVersion}>{promptShort}</code></td>
                      <td data-label="Cell Repair F1"><F1Whisker stat={metrics.f1} isLlm={isLlm} /></td>
                      <td data-label="Recovery">{fmtRange(metrics.recovery)}</td>
                      <td data-label="Damage">{fmtRange(metrics.damage)}</td>
                      <td data-label="Status">{renderStatusCell(row, metrics)}</td>
                      <td data-label="Details" className="col-action">
                        <button type="button" className="drawer-btn" aria-expanded={isOpen} onClick={() => setExpandedId(isOpen ? null : row.id)}>
                          {isOpen ? "Hide" : "Details"}
                        </button>
                      </td>
                    </tr>
                    {isOpen && (
                      <tr className="drawer-row">
                        <td colSpan={7}>
                          <div className="row-drawer">
                            <dl>
                              <div><dt>Trials (Unique cases)</dt><dd>{metrics.trials} ({metrics.uniqueCases})</dd></div>
                              <div><dt>OK / Agent fail / Infra fail</dt><dd>{metrics.ok} / {metrics.agentFailures} / {row.infraFailures}</dd></div>
                              <div><dt>Schema validity</dt><dd>{percent(row.schemaValidity ?? null)}</dd></div>
                              <div><dt>Valid primary keys</dt><dd>{row.validPrimaryKeys ?? "—"}</dd></div>
                              <div><dt>Dup precision / recall</dt><dd>{percent(row.dupPrecision ?? null)} / {percent(row.dupRecall ?? null)}</dd></div>
                              <div><dt>Mean runtime</dt><dd>{formatDurationMs(row.meanRuntimeMs)}</dd></div>
                            </dl>
                            {row.note && <p className="drawer-note"><strong>Note:</strong> {row.note}</p>}
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
              {filteredRows.length === 0 && (
                <tr><td colSpan={7} className="empty-cell">No agents match the active filters.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </SpotlightCard>

      <SpotlightCard as="section" className="panel result-table">
        <h2>Recording coverage (model × dataset × prompt)</h2>
        <p className="sub-caption">Hover or focus any status badge to see the full recording status.</p>
        <div className="table-fit" aria-label="Recording coverage table">
          <table className="cov-table responsive-cards">
            <thead><tr><th>Model</th><th>Prompt</th><th>Orders</th><th>Sensors</th><th>Catalog</th></tr></thead>
            <tbody>{evalSummary.coverage.map((row) => {
              const cells: [Dataset, string][] = [["orders", row.datasets.orders], ["sensors", row.datasets.sensors], ["catalog", row.datasets.catalog]];
              return <tr key={`${row.model}-${row.promptVersion}`}>
                <th scope="row" data-label="Model"><code>{row.model}</code></th>
                <td data-label="Prompt"><code>{row.promptVersion === "pandas-clean-v2" ? "v2" : "v1"}</code></td>
                {cells.map(([ds, st]) => {
                  const badge = shortStatusBadge(st);
                  return <td key={ds} data-label={datasets[ds].name}><span className={coveragePillClass(st)} title={badge.full}>{badge.label}</span></td>;
                })}
              </tr>;
            })}</tbody>
          </table>
        </div>
      </SpotlightCard>
    </>}

    <SpotlightCard as="section" className="panel result-table">
      <h2>Replay runs on dev seeds 23 and 77 (18 cases)</h2>
      <p className="sub-caption">Precomputed dev replays shipped in <code>web/public/replays/</code> for instant Lab inspection.</p>
      <div className="table-fit" aria-label="Agent scores table">
        <table className="responsive-cards">
          <thead><tr><th>Agent</th><th>Runs</th><th>Cell Repair F1</th><th>Recovery</th><th>Damage</th><th>Net score</th></tr></thead>
          <tbody>{groups.map((group) => <tr key={group.agent}>
            <th scope="row" data-label="Agent">{agents[group.agent]}</th>
            <td data-label="Runs">{group.group.length}</td>
            <td data-label="Cell Repair F1">{fmtRange(group.f1)}</td>
            <td data-label="Recovery">{fmtRange(group.recovery)}</td>
            <td data-label="Damage">{fmtRange(group.damage)}</td>
            <td data-label="Net score">{group.net?.mean.toFixed(1)}<small>{group.net?.min.toFixed(1)}–{group.net?.max.toFixed(1)}</small></td>
          </tr>)}</tbody>
        </table>
      </div>
    </SpotlightCard>

    <SpotlightCard as="section" className="panel result-table">
      <div className="section-bar">
        <div>
          <h2>Recovery by corruption</h2>
          <p className="sub-caption">Scope: Dev replay runs on seeds <code>23</code> and <code>77</code> (18 cases) — Oracle, Rule-based cleaner, and No-op.</p>
        </div>
        <div className="heatmap-legend" aria-label="Heatmap color scale">
          <span className="hm-key high">High ≥75%</span>
          <span className="hm-key mid">Mid 25–74%</span>
          <span className="hm-key low">Low &lt;25%</span>
          <span className="hm-key na">n/a (—)</span>
        </div>
      </div>
      <div className="overflow" tabIndex={0} aria-label="Recovery by corruption heatmap">
        <table className="heatmap">
          <thead><tr><th>Agent</th>{index.kinds.map((kind) => <th key={kind}>{labels[kind]}</th>)}</tr></thead>
          <tbody>{groups.map(({ agent, group }) => <tr key={agent}><th scope="row">{agents[agent]}</th>
            {index.kinds.map((kind) => {
              const total = group.reduce((sum, run) => sum + (run.scores.per_type[kind]?.injected ?? 0), 0);
              const fixed = group.reduce((sum, run) => sum + (run.scores.per_type[kind]?.restored ?? 0), 0);
              const rate = total ? fixed / total : null;
              const cls = rate === null ? "na" : rate >= 0.75 ? "high" : rate >= 0.25 ? "mid" : "low";
              const title = rate === null
                ? `${labels[kind]}: n/a (row-level defect or 0 cell-level injections)`
                : `${agents[agent]} · ${labels[kind]}: ${fixed}/${total} cells restored (${percent(rate)})`;
              return <td className={cls} key={kind} title={title}>{percent(rate)}</td>;
            })}</tr>)}</tbody>
        </table>
      </div>
    </SpotlightCard>

    <SpotlightCard as="section" className="panel shame" id="shame">
      <h2>Hall of Shame</h2>
      <p className="sub-caption">Excludes oracle and no-op. Real failure categories with offending code extracted from frozen recordings and fresh-seed trials (<code>2001–2020</code>).</p>
      {evalSummary?.shameCategories && (
        <div className="shame-cards">
          {evalSummary.shameCategories.map((cat) => (
            <article className="shame-card" key={cat.category}>
              <div className="shame-card-head">
                <h3><InlineCode text={cat.category} /></h3>
                <span className="pill pill-fail">{cat.recordings} {cat.recordings === 1 ? "rec" : "recs"}</span>
              </div>
              {cat.model && <p className="shame-meta"><strong>Model:</strong> {cat.model} · <span>{cat.trialsOrAttempts}</span></p>}
              <p className="shame-cause"><InlineCode text={cat.cause ?? cat.detail} /></p>
              {cat.codeSnippet && (
                <pre className="shame-code"><code>{cat.codeSnippet}</code></pre>
              )}
              <div className="shame-card-foot">
                {cat.replayConfig ? (
                  <a className="sub-link" href={route("lab", cat.replayConfig)}>Inspect dataset replay in Lab →</a>
                ) : (
                  <span className="shame-no-replay">Failed before producing runnable code (no replay)</span>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
      <div className="card-grid two" style={{ marginTop: "20px" }}>
        <div><h3>Lowest Cell Repair F1 (dev replays, excluding oracle &amp; no-op)</h3><ol>{worst.map((item) => <li key={replayKey(item.config)}><a href={route("lab", item.config)}>
          {datasets[item.config.dataset].name} · {item.config.level} · seed {item.config.seed}<small>{agents[item.config.agent]} · {percent(item.scores.repair_f1)}</small>
        </a></li>)}</ol></div>
        <div><h3>Collateral damage &gt; 0 (dev replays)</h3>
          {damage.length > 0 ? <ol>{damage.map((item) => <li key={replayKey(item.config)}><a href={route("lab", item.config)}>
            {datasets[item.config.dataset].name} · {item.config.level} · seed {item.config.seed}<small>{agents[item.config.agent]} · {item.scores.damaged_cells} damaged cells</small>
          </a></li>)}</ol> : <p>No shipped dev replay caused collateral damage (0 damaged cells across all non-trivial replays).</p>}
        </div>
      </div>
    </SpotlightCard>
  </>;
}
