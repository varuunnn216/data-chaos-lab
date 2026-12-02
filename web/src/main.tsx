import { createRoot } from "react-dom/client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode, UIEvent } from "react";
import {
  agents, cellState, coveragePillClass, datasets, evalRowState, initial, labels, levels, percent,
  prepareDiff, readRoute, renderCell, replayKey, route, summarize, visibleDiffRows,
} from "./model";
import type { Agent, Config, Dataset, EvalSummary, Kind, Page, ReplayIndex, Run, Status, Summary } from "./model";
import { useLive } from "./useLive";
import { ChaosGridBackground, CountUp, handleSpotlightMove, SpotlightCard } from "./bits";
import "./style.css";

const nav: [Page, string][] = [["lab", "Lab"], ["leaderboard", "Leaderboard"], ["break", "Break It"], ["methodology", "Methodology"]];
const names: Record<Status, string> = { fixed: "Fixed", missed: "Missed", damaged: "Damage" };
const marks: Record<Status, string> = { fixed: "✓", missed: "!", damaged: "×" };

function Mark({ type = "brand" }: { type?: string }) {
  return <span className={`mark mark-${type}`} aria-hidden="true"><i /><i /><i /><i /></span>;
}

function Header({ page }: { page: Page }) {
  return <header className="header"><div className="header-wrap">
    <a className="brand" href={route("home")}><Mark /> <span>Data Chaos Lab</span></a>
    <nav aria-label="Main navigation">{nav.map(([key, label]) => (
      <a key={key} href={route(key)} aria-current={page === key ? "page" : undefined}>{label}</a>
    ))}</nav>
    <div className="header-right">
      <a className="repo-link" href="https://github.com/varuunnn216/data-chaos-lab" target="_blank" rel="noopener noreferrer">GitHub ↗</a>
      <span className="privacy"><i /> Browser-based</span>
    </div>
  </div></header>;
}

function Home({ index }: { index?: ReplayIndex }) {
  const sample = index?.runs.find((entry) => replayKey(entry.config) === replayKey(initial));
  function roulette() {
    if (!index) return;
    const eligible = index.runs.filter((entry) => entry.config.agent === "baseline");
    const random = new Uint32Array(1);
    crypto.getRandomValues(random);
    location.hash = route("lab", eligible[random[0] % eligible.length].config);
  }
  return <>
    <section className="hero">
      <div className="hero-copy">
        <span className="hero-label">IN-BROWSER BENCHMARK · PYODIDE 0.29.4</span>
        <h1 className="blur-reveal">Clean data.<br /><em>Make a mess.</em><br />Measure the repair.</h1>
        <p className="blur-reveal-delay">Inject deterministic, ledger-tracked chaos into synthetic tables, replay cleaning runs, and score every cell against the clean reference.</p>
        <div className="actions"><a className="button primary" href={route("lab")}>Open the lab</a>
          <button className="button secondary" onClick={roulette} disabled={!index}><span aria-hidden="true">⤨</span> Chaos Roulette</button></div>
      </div>
      <SpotlightCard as="aside" className="hero-preview" aria-labelledby="preview-title">
        <div className="preview-head"><div><Mark type="orders" /><span id="preview-title">Orders replay</span></div><span className="tag">Rough</span></div>
        <div className="preview-visual" aria-hidden="true">
          <div className="preview-col-label"><span>Corrupted input</span><span>Cleaned output</span></div>
          <div className="tiles">{Array.from({ length: 48 }, (_, i) => <i key={i} className={
            [1, 12, 19, 29, 41].includes(i) ? "tile-bad" : [6, 15, 23, 33, 45].includes(i) ? "tile-good" :
              [11, 30].includes(i) ? "tile-damage" : ""} />)}</div>
        </div>
        {sample && <div className="preview-stats">
          <div><span>Cell Repair F1</span><strong><CountUp value={sample.scores.repair_f1} mode="percent" /></strong></div>
          <div><span>Restored cells</span><strong><CountUp value={sample.scores.restored_cells} mode="integer" /></strong></div>
          <div><span>Damaged cells</span><strong><CountUp value={sample.scores.damaged_cells} mode="integer" /></strong></div>
        </div>}
        <a className="sub-link" href={route("lab")}>Inspect this replay →</a>
      </SpotlightCard>
    </section>
    <section className="datasets" aria-labelledby="dataset-heading">
      <div className="section-head"><div><h2 id="dataset-heading">Choose a dataset</h2><p>Each synthetic dataset has a clean reference table and an exact, reversible ledger of injected defects.</p></div></div>
      <div className="card-grid">{Object.entries(datasets).map(([key, item]) => {
        const rows = index?.runs.find((run) => run.config.dataset === key)?.cleanRows;
        return <a className="dataset-card panel spotlight" key={key} href={route("lab", { ...initial, dataset: key as Dataset })} onMouseMove={handleSpotlightMove}>
          <div className="card-top"><Mark type={item.icon} /><span>{item.subject}</span></div>
          <h3>{item.name}</h3><p>{item.about}</p>
          {rows && <span className="row-count">{rows.toLocaleString("en")} source rows →</span>}
        </a>;
      })}</div>
    </section>
    <div className="notice"><strong>Live execution is optional.</strong> Static replays and the leaderboard load immediately with zero Python runtime download. Selecting <em>Run live</em> downloads the self-hosted Pyodide runtime on demand (<strong>13.0 MiB</strong> transfer; ~<strong>19.4 s</strong> cold start on a throttled 10 Mbps / 4× CPU profile; cached by a versioned service worker for repeat visits). You can cancel while it loads.</div>
  </>;
}

function Heading({ eyebrow, title, children }: { eyebrow?: string; title: string; children: ReactNode }) {
  return <div className="page-heading">
    {eyebrow && <span className="page-eyebrow">{eyebrow}</span>}
    <h1 className="blur-reveal">{title}</h1>
    <p className="blur-reveal-delay">{children}</p>
  </div>;
}

function Controls({ config, index, onChange, disabled }: {
  config: Config; index: ReplayIndex; onChange(config: Config): void; disabled: boolean;
}) {
  return <fieldset className="controls panel" disabled={disabled}>
    <legend>Run configuration</legend>
    <label>Dataset<select value={config.dataset} onChange={(event) => onChange({ ...config, dataset: event.target.value as Dataset })}>
      {Object.entries(datasets).map(([key, item]) => <option value={key} key={key}>{item.name}</option>)}
    </select></label>
    <label>Seed<input key={config.seed} defaultValue={config.seed} type="number" min={0} max={0xffffffff} step={1}
      onBlur={(event) => {
        const next = event.target.valueAsNumber;
        if (event.target.validity.valid && Number.isInteger(next)) onChange({ ...config, seed: next });
        else event.target.value = String(config.seed);
      }} onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} /></label>
    <label>Chaos level<select value={config.level} onChange={(event) => {
      const level = event.target.value as Config["level"];
      onChange({ ...config, level, intensity: level === "custom" ? { ...index.presets[config.level === "custom" ? "rough" : config.level] } : undefined });
    }}>
      {levels.map((level) => <option value={level} key={level}>{level[0].toUpperCase() + level.slice(1)}</option>)}
      <option value="custom">Custom</option>
    </select></label>
    <label>Cleaner<select value={config.agent} onChange={(event) => onChange({ ...config, agent: event.target.value as Agent })}>
      {Object.entries(agents).map(([key, name]) => <option value={key} key={key}>{name}</option>)}
    </select></label>
  </fieldset>;
}

function Corruptions({ config, index, change, disabled }: {
  config: Config; index: ReplayIndex; change(config: Config): void; disabled: boolean;
}) {
  const selected = config.level === "custom" ? config.intensity! : index.presets[config.level];
  const set = (kind: Kind, value: number) => change({ ...config, level: "custom", intensity: { ...selected, [kind]: value } });
  return <details className="config-details panel">
    <summary>Corruption controls <span>{Object.values(selected).filter(Boolean).length} enabled</span></summary>
    <fieldset disabled={disabled}><legend className="sr-only">Corruption intensity</legend>
      {index.kinds.map((kind) => <div className="intensity" key={kind}>
        <label className="toggle"><input type="checkbox" checked={selected[kind] > 0}
          onChange={(event) => set(kind, event.target.checked ? index.presets.rough[kind] : 0)} />{labels[kind]}</label>
        <input type="range" aria-label={`${labels[kind]} intensity`} min={0} max={100} value={selected[kind]} onChange={(event) => set(kind, event.target.valueAsNumber)} />
        <span>{selected[kind]}%</span>
      </div>)}
    </fieldset>
  </details>;
}

function LiveStatus({ live }: { live: ReturnType<typeof useLive> }) {
  const { phase } = live;
  if (phase.kind === "error") return <p className="message error" role="alert">{phase.message}</p>;
  if (!live.busy) return null;
  return <div className="live-status panel">
    <div role="status" aria-live="polite">{phase.kind === "loading" ? (
      <><strong>Preparing the Python runtime</strong><progress aria-label="Runtime download" max={phase.total || 1}
        value={phase.total ? phase.loaded : undefined} />
        {phase.total > 0 && <span>{(phase.loaded / 1048576).toFixed(1)} / {(phase.total / 1048576).toFixed(1)} MiB verified asset payload</span>}</>
    ) : phase.kind === "running" && <strong>Cleaning and scoring {phase.count > 1 ? `${phase.index + 1} of ${phase.count}` : "the dataset"}…</strong>}</div>
    <button className="button secondary" onClick={live.cancel}>Cancel</button>
  </div>;
}

function Scorecard({ run }: { run: Run }) {
  const { scores } = run;
  return <>
    <div className="score-grid">
      <SpotlightCard className="panel score headline"><span>Cell Repair F1</span><strong><CountUp value={scores.repair_f1} mode="percent" /></strong><small>2 × Precision × Recall ÷ (Precision + Recall)</small></SpotlightCard>
      <SpotlightCard className="panel score"><span>Precision</span><strong><CountUp value={scores.precision} mode="percent" /></strong><small>Restored cells ÷ all changed &amp; added cells ({scores.restored_cells.toLocaleString("en")} / {scores.changed_cells.toLocaleString("en")})</small></SpotlightCard>
      <SpotlightCard className="panel score"><span>Recall</span><strong><CountUp value={scores.recovery_rate} mode="percent" /></strong><small>Restored cells ÷ net corrupted truth cells ({scores.restored_cells.toLocaleString("en")} / {scores.injected_cells.toLocaleString("en")})</small></SpotlightCard>
      <SpotlightCard className="panel score"><span>Recovery rate</span><strong><CountUp value={scores.recovery_rate} mode="percent" /></strong><small>{scores.restored_cells.toLocaleString("en")} of {scores.injected_cells.toLocaleString("en")} corrupted cells repaired</small></SpotlightCard>
      <SpotlightCard className="panel score"><span>Collateral damage</span><strong><CountUp value={scores.damage_rate} mode="percent" /></strong><small>{scores.damaged_cells.toLocaleString("en")} originally correct cells damaged</small></SpotlightCard>
      <SpotlightCard className="panel score"><span>Net score</span><strong><CountUp value={scores.net_score} mode="decimal" /></strong><small>100 × (recovery − damage)</small></SpotlightCard>
    </div>
    <details className="panel metrics"><summary>Additional metrics</summary>
      <dl>
        <div><dt>Precision</dt><dd>{percent(scores.precision)}</dd></div>
        <div><dt>Duplicate precision / recall</dt><dd>{percent(scores.duplicate_precision)} / {percent(scores.duplicate_recall)}</dd></div>
        <div><dt>Schema validity</dt><dd>{percent(scores.schema_validity)}</dd></div>
        <div><dt>Primary key validity</dt><dd>{scores.valid_primary_keys ? "Valid" : "Invalid"}</dd></div>
        <div><dt>Source rows retained</dt><dd>{scores.retained_truth_rows} / {run.cleanRows}</dd></div>
        <div><dt>Idempotent</dt><dd>{run.idempotent ? "Yes" : "No"}</dd></div>
      </dl>
      <div className="overflow" tabIndex={0} aria-label="Per-corruption metrics">
        <table><thead><tr><th>Corruption</th><th>Cell recovery</th><th>Collateral damage in affected rows</th></tr></thead>
          <tbody>{Object.entries(scores.per_type).map(([key, counts]) =>
            <tr key={key}><th scope="row">{labels[key as Kind]}</th>
              <td>{counts.injected ? `${counts.restored} / ${counts.injected}` : "—"}</td>
              <td>{counts.correct_in_affected_rows ? `${counts.damaged_in_affected_rows} / ${counts.correct_in_affected_rows}` : "—"}</td>
            </tr>)}</tbody>
        </table>
      </div>
    </details>
  </>;
}

function Diff({ run }: { run: Run }) {
  const [start, setStart] = useState(0);
  const [markedOnly, setMarkedOnly] = useState(false);
  const [filterRevision, setFilterRevision] = useState(0);
  const [changeCursor, setChangeCursor] = useState(0);
  const prepared = useMemo(() => prepareDiff(run), [run]);
  const { status, injected, duplicates, original, repaired, ids, markedRows } = prepared;
  const shown = visibleDiffRows(ids, markedRows, markedOnly);
  const changedIndices = useMemo(
    () => shown.reduce<number[]>((acc, id, idx) => (markedRows.has(id) ? [...acc, idx] : acc), []),
    [shown, markedRows],
  );
  const rowHeight = 48;
  const safeStart = Math.min(start, Math.max(0, shown.length - 1));
  const leftPane = useRef<HTMLDivElement>(null);
  const rightPane = useRef<HTMLDivElement>(null);
  const colWidth = (col: string) => (["email", "timestamp", "description"].includes(col) ? "240px" : ["customer", "product", "sku"].includes(col) ? "180px" : "152px");
  const trackStyle = { gridTemplateColumns: `66px ${run.columns.map(colWidth).join(" ")}` };
  const scrollToRow = (rowIndex: number) => {
    const top = Math.max(0, rowIndex * rowHeight);
    if (leftPane.current) leftPane.current.scrollTop = top;
    if (rightPane.current) rightPane.current.scrollTop = top;
    setStart(Math.max(0, rowIndex - 2));
  };
  useEffect(() => {
    if (changedIndices.length > 0 && !markedOnly) {
      setChangeCursor(0);
      scrollToRow(changedIndices[0]);
    }
  }, [run, markedOnly, changedIndices]);
  const jumpNextChange = () => {
    if (!changedIndices.length) return;
    const next = (changeCursor + 1) % changedIndices.length;
    setChangeCursor(next);
    scrollToRow(changedIndices[next]);
  };
  const scroll = (event: UIEvent<HTMLDivElement>, side: number) => {
    const top = event.currentTarget.scrollTop;
    const other = side ? leftPane.current : rightPane.current;
    if (other && other.scrollTop !== top) other.scrollTop = top;
    setStart(Math.max(0, Math.floor(top / rowHeight) - 2));
  };
  return <section className="diff panel" aria-labelledby="diff-title">
    <div className="panel-title"><div><h2 id="diff-title">Cell diff</h2><p>Corrupted input and cleaned output share the same row IDs. Scrolled to the first changed row.</p></div>
      <div className="diff-tools">
        <button type="button" className="button secondary" disabled={!changedIndices.length} onClick={jumpNextChange}>
          Next change ({changedIndices.length ? `${(changeCursor % changedIndices.length) + 1}/${changedIndices.length}` : "0"})
        </button>
        <label className="toggle"><input type="checkbox" checked={markedOnly}
          onChange={(event) => { setMarkedOnly(event.target.checked); setStart(0); setChangeCursor(0); setFilterRevision((current) => current + 1); }} /> Changes only</label>
      </div></div>
    <div className="legend"><span className="cell-injected">◇ Injected</span>
      {Object.entries(names).map(([key, label]) => <span key={key} className={`cell-${key}`}>{marks[key as Status]} {label}</span>)}</div>
    <div className="diff-panes">
      {[original, repaired].map((table, side) => {
        const title = side ? "Cleaned output" : "Corrupted input";
        return <div className="diff-pane" key={side}>
          <h3>{title}</h3>
          <div key={filterRevision} ref={side ? rightPane : leftPane} className="table-scroll" tabIndex={0} role="region" aria-label={`Scrollable ${title.toLowerCase()}`} onScroll={(event) => scroll(event, side)}>
            <div className="virtual-table" role="table" aria-label={title} aria-rowcount={shown.length + 1} aria-colcount={run.columns.length + 1}>
              <div className="virtual-header virtual-line" role="row" style={trackStyle}>
                <span role="columnheader" className="row-key">ID</span>
                {run.columns.map((column) => <span role="columnheader" key={column}>{column}</span>)}
              </div>
              <div role="rowgroup" className="virtual-body" style={{ height: shown.length * rowHeight }}>
                {shown.slice(safeStart, safeStart + 17).map((id, offset) => <div role="row" aria-rowindex={safeStart + offset + 2}
                  key={id} className="virtual-line virtual-row" style={{ ...trackStyle, top: (safeStart + offset) * rowHeight, height: rowHeight }}>
                  <span role="rowheader" className="row-key" title={duplicates.has(id) ? "Injected duplicate row" : undefined}>{duplicates.has(id) && "◇ "}{id}</span>
                  {run.columns.map((column, col) => {
                    const row = table.get(id);
                    const state = cellState(side as 0 | 1, id, col, status, injected, duplicates);
                    const text = row ? renderCell(row[col]) : "Removed";
                    const tag = state === "injected" ? "◇ Injected" : state ? `${marks[state]} ${names[state]}` : "";
                    return <span role="cell" key={column} className={state ? `cell-${state}` : ""}
                      title={tag ? `${tag}: ${text}` : text}>{tag && <small>{tag}</small>}<span>{text}</span></span>;
                  })}
                </div>)}
              </div>
            </div>
          </div>
        </div>;
      })}
    </div>
    <p className="table-count">{shown.length.toLocaleString("en")} rows in view · Scroll to inspect more cells</p>
  </section>;
}

function download(run: Run) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(run)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${replayKey(run.config)}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function fixtureForTests() {
  const search = new URLSearchParams(location.search);
  return search.has("timeout") ? "timeout" : search.has("copy") ? "copy" : undefined;
}

function Lab({ config, index }: { config: Config; index: ReplayIndex }) {
  const live = useLive();
  const [replay, setReplay] = useState<Run>();
  const [liveRun, setLiveRun] = useState<Run>();
  const [error, setError] = useState("");
  const [share, setShare] = useState("");
  const key = replayKey(config);
  const match = config.level !== "custom" && index.runs.some((item) => replayKey(item.config) === key);
  const run = liveRun && route("lab", liveRun.config) === route("lab", config) ? liveRun : replay && replayKey(replay.config) === key ? replay : undefined;
  useEffect(() => {
    setReplay(undefined);
    setError("");
    setShare("");
    if (!match) return;
    const abort = new AbortController();
    fetch(`/replays/${key}.json`, { signal: abort.signal }).then((response) => {
      if (!response.ok) throw new Error("Could not load the replay.");
      return response.json() as Promise<Run>;
    }).then(setReplay).catch(() => { if (!abort.signal.aborted) setError("Could not load the replay. Reload to try again."); });
    return () => abort.abort();
  }, [key, match]);
  const change = (next: Config) => { location.hash = route("lab", next); };
  async function copy() {
    try { await navigator.clipboard.writeText(location.href); setShare("Link copied."); }
    catch { setShare("Copy the URL from your address bar."); }
  }
  return <>
    <Heading eyebrow="Interactive Sandbox" title="The Lab">Inspect a precomputed replay or run the cleaner live on any seed and corruption recipe in Pyodide.</Heading>
    <Controls config={config} index={index} onChange={change} disabled={live.busy} />
    <Corruptions config={config} index={index} change={change} disabled={live.busy} />
    <div className="lab-actions">
      <div className="mode"><i /> {run === liveRun && run ? "Live result" : match ? "Static replay" : "Custom run"}</div>
      <div className="actions"><button className="button secondary" onClick={copy}>Copy share link</button>
        <button className="button secondary" disabled={!run} onClick={() => run && download(run)}>Export JSON</button>
        <button className="button primary" disabled={live.busy}
          onClick={() => live.run([config], true, ([result]) => setLiveRun(result as Run), import.meta.env.MODE === "test" ? fixtureForTests() : undefined)}>Run live</button>
      </div>
    </div>
    {share && <p role="status">{share}</p>}
    <LiveStatus live={live} />
    {error && <p className="message error" role="alert">{error}</p>}
    {run ? <>
      <Scorecard run={run} /><Diff key={`${key}-${run === liveRun}`} run={run} />
      <details className="panel code"><summary>Cleaner code and plan</summary><p>{run.plan}</p>
        <p>Recorded cleaner runtime {run.runtimeMs.toFixed(1)} ms</p><pre><code>{run.code}</code></pre>
        <p className="code-note">Library source as shipped in the <code>chaoslab</code> package.</p></details>
    </> : !error && <p className="notice" role="status">{match ? "Loading static replay…" : "This configuration has no static replay. Select Run live to generate and score it."}</p>}
  </>;
}

function Leaderboard({ index, evalSummary }: { index: ReplayIndex; evalSummary?: EvalSummary }) {
  const groups = summarize(index.runs);
  const fmt = (stat: { mean: number; min: number; max: number } | null) =>
    stat ? <>{percent(stat.mean)}<small>{percent(stat.min)}–{percent(stat.max)}</small></> : "—";
  const nonTrivialReplays = index.runs.filter((run) => run.config.agent !== "oracle" && run.config.agent !== "noop");
  const worst = [...nonTrivialReplays].sort((a, b) => a.scores.repair_f1 - b.scores.repair_f1).slice(0, 3);
  const damage = [...nonTrivialReplays].filter((run) => run.scores.damaged_cells > 0).sort((a, b) => b.scores.damaged_cells - a.scores.damaged_cells).slice(0, 3);
  return <>
    <Heading eyebrow="Held-Out & Replay Results" title="Leaderboard">Final v1 evaluation. LLM coverage is partial. Free-tier models, one generation per cell.</Heading>
    {evalSummary && <>
      <div className="notice">
        <p><strong>{evalSummary.status}</strong> {evalSummary.caveat} Fresh frozen seeds <code>2001–2020</code> ({evalSummary.uniqueCasesTotal} unique cases, {evalSummary.totalTrials.toLocaleString("en")} sandbox trials).</p>
        <p style={{ marginTop: "8px" }}><strong>Baseline disclosure:</strong> {evalSummary.baselineDisclosure}</p>
        <p style={{ marginTop: "8px" }}><strong>Generic baseline known limitation:</strong> <code>generic_baseline</code> is idempotent in only 30 of 180 fresh-seed cases (left untuned and unchanged for v1; v1.1 item: fix and re-evaluate on new frozen seeds <code>3001–3020</code>).</p>
      </div>
      <SpotlightCard as="section" className="panel result-table"><h2>Held-out evaluation (seeds 2001–2020)</h2>
        <p className="scroll-hint">Scroll horizontally to view all columns →</p>
        <div className="overflow" tabIndex={0} aria-label="Held-out evaluation table">
          <table><thead><tr><th>Agent &amp; Coverage</th><th>Prompt</th><th>Trials (Unique)</th><th>OK / Fail</th><th>Cell Repair F1</th><th>Recovery</th><th>Damage</th><th>Idempotent</th></tr></thead>
            <tbody>{evalSummary.rows.map((row) => {
              const state = evalRowState(row);
              const infraOnly = !row.hasRecording && row.note === "attempted, failed: infrastructure";
              return <tr key={row.id}><th scope="row">{row.label}
                {row.coveredDatasets && <small>Datasets: {row.coveredDatasets}</small>}
                {row.note && !infraOnly && <small>{row.note}</small>}
              </th>
                <td><code>{row.promptVersion}</code></td>
                <td>{row.trials} ({row.uniqueCases})</td>
                <td>{infraOnly ? <span className="pill pill-warn">attempted, failed: infrastructure</span> : state === "no recording" ? <span className="pill pill-none">no recording</span> : `${row.ok} / ${row.agentFailures}`}</td>
                <td>{infraOnly ? <span className="pill pill-warn">attempted, failed: infrastructure</span> : state === "no recording" ? <span className="pill pill-none">no recording</span> : fmt(row.f1)}</td>
                <td>{fmt(row.recovery)}</td>
                <td>{fmt(row.damage)}</td>
                <td>{row.idempotent ?? "—"}</td>
              </tr>;
            })}</tbody></table>
        </div></SpotlightCard>
      <SpotlightCard as="section" className="panel result-table"><h2>Recording coverage (model × dataset × prompt)</h2>
        <p className="scroll-hint">Scroll horizontally to view all columns →</p>
        <div className="overflow" tabIndex={0} aria-label="Recording coverage table">
          <table><thead><tr><th>Model</th><th>Prompt</th><th>Orders</th><th>Sensors</th><th>Catalog</th></tr></thead>
            <tbody>{evalSummary.coverage.map((row) => <tr key={`${row.model}-${row.promptVersion}`}>
              <th scope="row"><code>{row.model}</code></th>
              <td><code>{row.promptVersion}</code></td>
              <td><span className={coveragePillClass(row.datasets.orders)}>{row.datasets.orders}</span></td>
              <td><span className={coveragePillClass(row.datasets.sensors)}>{row.datasets.sensors}</span></td>
              <td><span className={coveragePillClass(row.datasets.catalog)}>{row.datasets.catalog}</span></td>
            </tr>)}</tbody></table>
        </div></SpotlightCard>
    </>}
    <SpotlightCard as="section" className="panel result-table"><h2>Replay runs on dev seeds 23 and 77 (18 cases)</h2>
      <p className="scroll-hint">Scroll horizontally to view all columns →</p>
      <div className="overflow" tabIndex={0} aria-label="Agent scores table">
        <table><thead><tr><th>Agent</th><th>Runs</th><th>Cell Repair F1</th><th>Recovery</th><th>Damage</th><th>Net score</th></tr></thead>
          <tbody>{groups.map((group) => <tr key={group.agent}><th scope="row">{agents[group.agent]}</th><td>{group.group.length}</td>
            <td>{fmt(group.f1)}</td><td>{fmt(group.recovery)}</td><td>{fmt(group.damage)}</td>
            <td>{group.net?.mean.toFixed(1)}<small>{group.net?.min.toFixed(1)}–{group.net?.max.toFixed(1)}</small></td></tr>)}</tbody></table>
      </div></SpotlightCard>
    <SpotlightCard as="section" className="panel result-table"><h2>Recovery by corruption</h2>
      <p className="scroll-hint">Scroll horizontally to view all columns →</p>
      <div className="overflow" tabIndex={0} aria-label="Recovery by corruption heatmap">
        <table className="heatmap"><thead><tr><th>Agent</th>{index.kinds.map((kind) => <th key={kind}>{labels[kind]}</th>)}</tr></thead>
          <tbody>{groups.map(({ agent, group }) => <tr key={agent}><th scope="row">{agents[agent]}</th>
            {index.kinds.map((kind) => {
              const total = group.reduce((sum, run) => sum + (run.scores.per_type[kind]?.injected ?? 0), 0);
              const fixed = group.reduce((sum, run) => sum + (run.scores.per_type[kind]?.restored ?? 0), 0);
              const rate = total ? fixed / total : null;
              return <td className={(rate ?? 0) >= .75 ? "high" : (rate ?? 0) >= .25 ? "mid" : "low"} key={kind}>{percent(rate)}</td>;
            })}</tr>)}</tbody></table></div></SpotlightCard>
    <SpotlightCard as="section" className="panel shame"><h2>Hall of Shame</h2>
      <p>Excludes oracle and no-op. Real failure categories from frozen recordings and fresh-seed trials (2001–2020):</p>
      {evalSummary?.shameCategories && <div className="overflow" tabIndex={0} aria-label="Failure categories table">
        <table><thead><tr><th>Failure Category</th><th>Recordings</th><th>Observed Count</th><th>One-Line Cause</th></tr></thead>
          <tbody>{evalSummary.shameCategories.map((cat) => <tr key={cat.category}>
            <th scope="row">{cat.category}</th>
            <td>{cat.recordings}</td>
            <td>{cat.trialsOrAttempts}</td>
            <td>{cat.detail.replace(/`/g, "")}</td>
          </tr>)}</tbody></table>
      </div>}
      <div className="card-grid two" style={{ marginTop: "18px" }}>
        <div><h3>Lowest Cell Repair F1 (dev replays, excluding oracle &amp; no-op)</h3><ol>{worst.map((item) => <li key={replayKey(item.config)}><a href={route("lab", item.config)}>
          {datasets[item.config.dataset].name} · {item.config.level} · seed {item.config.seed}<small>{agents[item.config.agent]} · {percent(item.scores.repair_f1)}</small>
        </a></li>)}</ol></div>
        <div><h3>Collateral damage &gt; 0 (dev replays)</h3>
          {damage.length > 0 ? <ol>{damage.map((item) => <li key={replayKey(item.config)}><a href={route("lab", item.config)}>
            {datasets[item.config.dataset].name} · {item.config.level} · seed {item.config.seed}<small>{agents[item.config.agent]} · {item.scores.damaged_cells} damaged cells</small>
          </a></li>)}</ol> : <p>No shipped dev replay caused collateral damage (0 damaged cells across all non-trivial replays).</p>}
        </div>
      </div></SpotlightCard>
  </>;
}

function Curve({ points }: { points: { name: string; runs: Summary[] }[] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const colors: Record<Agent, string> = { baseline: "#cbf480", noop: "#ffcf84", oracle: "#c9b4fa" };
    function draw() {
      const target = canvas.current;
      const context = target?.getContext("2d");
      if (!target || !context) return;
      const width = target.clientWidth;
      const height = target.clientHeight;
      const scale = devicePixelRatio || 1;
      target.width = width * scale;
      target.height = height * scale;
      context.scale(scale, scale);
      const left = 54, right = width - 24, top = 16, bottom = height - 39;
      const x = (i: number) => left + (right - left) * i / Math.max(1, points.length - 1);
      const y = (value: number) => bottom - (bottom - top) * value;
      context.font = "12px system-ui";
      for (const tick of [0, .25, .5, .75, 1]) {
        context.strokeStyle = "#35433a";
        context.beginPath(); context.moveTo(left, y(tick)); context.lineTo(right, y(tick)); context.stroke();
        context.fillStyle = "#acb9af";
        context.textAlign = "right";
        context.fillText(percent(tick).replace(".0", ""), left - 8, y(tick) + 4);
      }
      context.textAlign = "center";
      points.forEach(({ name }, i) => context.fillText(name, x(i), bottom + 22));
      (Object.keys(agents) as Agent[]).forEach((agent, order) => {
        const values = points.flatMap(({ runs }, i) => {
          const run = runs.find((item) => item.config.agent === agent);
          return run ? [[x(i), y(run.scores.repair_f1)]] : [];
        });
        context.strokeStyle = colors[agent];
        context.fillStyle = colors[agent];
        context.lineWidth = 2;
        context.setLineDash(order === 1 ? [6, 5] : order === 2 ? [2, 4] : []);
        context.beginPath();
        values.forEach(([x, y], i) => { if (i === 0) context.moveTo(x, y); else context.lineTo(x, y); });
        context.stroke();
        values.forEach(([x, y]) => { context.beginPath(); context.arc(x, y, 3, 0, Math.PI * 2); context.fill(); });
      });
    }
    const observer = new ResizeObserver(draw);
    observer.observe(element);
    draw();
    return () => observer.disconnect();
  }, [points]);
  return <figure className="curve"><canvas ref={canvas} aria-hidden="true" />
    <figcaption><span className="line-baseline">● Rule-based cleaner</span>
      <span className="line-noop">– No-op</span><span className="line-oracle">·· Oracle</span></figcaption></figure>;
}

function BreakIt({ config, index }: { config: Config; index: ReplayIndex }) {
  const live = useLive();
  const [result, setResult] = useState<{ key: string; runs: Summary[] }>();
  const selected = config.level === "custom" ? config.intensity! : index.presets[config.level];
  const sweep = [0, 25, 50, 75, 100];
  const sweepConfigs = sweep.flatMap((step) => (Object.keys(agents) as Agent[]).map((agent): Config => ({
    ...config, agent, level: "custom",
    intensity: Object.fromEntries(index.kinds.map((kind) => [kind, Math.round(selected[kind] * step / 100)])) as Record<Kind, number>,
  })));
  const key = route("break", config);
  const hasLive = result?.key === key;
  const presets = index.runs.filter((run) => run.config.dataset === config.dataset && run.config.seed === config.seed);
  const points = hasLive ? sweep.map((step, index) => ({ name: `${step}%`, runs: result.runs.slice(index * 3, index * 3 + 3) })) :
    levels.map((level) => ({ name: level, runs: presets.filter((run) => run.config.level === level) }));
  const change = (next: Config) => { location.hash = route("break", next); };
  return <>
    <Heading eyebrow="Stress Testing" title="Break It">Compare the three presets; run the live sweep for finer intensity steps.</Heading>
    <Controls config={config} index={index} onChange={change} disabled={live.busy} />
    <Corruptions config={config} index={index} change={change} disabled={live.busy} />
    <div className="lab-actions"><div className="mode"><i /> {hasLive ? "Live sweep" : "Static preset comparison"}</div>
      <button className="button primary" disabled={live.busy}
        onClick={() => live.run(sweepConfigs, false, (runs) => setResult({ key, runs }))}>Run live sweep</button>
    </div>
    <LiveStatus live={live} />
    {points.some((point) => point.runs.length > 0) ? (
      <section className="panel result-table"><h2>Repair F1 by intensity</h2>
        <p>{hasLive ? "Each point scales the selected corruption intensities." : "Measured replay scores for the available presets."}</p>
        <Curve points={points} />
        <div className="overflow" tabIndex={0} aria-label="Repair F1 by intensity table">
          <table><thead><tr><th>Intensity</th>{Object.entries(agents).map(([key, name]) => <th key={key}>{name}</th>)}</tr></thead>
            <tbody>{points.map((point) => <tr key={point.name}><th scope="row">{point.name}</th>
              {(Object.keys(agents) as Agent[]).map((agent) => {
                const score = point.runs.find((run) => run.config.agent === agent)?.scores.repair_f1 ?? null;
                return <td key={agent}>{percent(score)}{score !== null && <meter aria-label={`${agents[agent]} at ${point.name}`} value={score} min={0} max={1} />}</td>;
              })}
            </tr>)}</tbody></table></div>
      </section>
    ) : <p className="notice">Pick a shipped seed or run a live sweep for this configuration.</p>}
  </>;
}

function Methodology() {
  return <>
    <Heading eyebrow="Benchmark Specification" title="Methodology">How Data Chaos Lab defines an error, scores Cell Repair F1, and protects held-out evaluation integrity.</Heading>
    <div className="method-grid">
      <SpotlightCard as="section" className="panel"><h2>Data and corruption</h2><p>Orders, sensors, and catalog entries are original synthetic data. A seed, dataset, and recipe determine the dirty data. The mutation ledger stores each edit and injected row in order and is reversible.</p>
        <p>Recovery counts net altered truth cells once. A cell may have multiple contributing corruption types. Per-type recovery can therefore overlap. Per-type damage counts collateral changes on rows affected by that corruption, so a damaged cell may appear in several type totals.</p></SpotlightCard>
      <SpotlightCard as="section" className="panel"><h2>Cell Repair F1</h2><p>Recall is correctly restored cells divided by net corrupted truth cells. Precision is correctly restored cells divided by all changed truth cells and added cells. F1 is the harmonic mean of precision and recall.</p>
        <p>F1 penalizes missed errors and harmful or unnecessary edits. An untouched input with no cell errors scores one by convention. Duplicate removal is tracked with separate precision and recall.</p></SpotlightCard>
      <SpotlightCard as="section" className="panel"><h2>Recovery and damage</h2><p>Damage is incorrectly changed, formerly correct cells divided by originally correct cells. Deleting a good row can damage all its cells. Added rows also count toward damage. Net score is 100 × (recovery − damage).</p>
        <p>At higher corruption rates, recovery has more opportunities and the pool of originally correct cells shrinks. Floats are compared with tolerance. Dates and explicit units use canonical forms.</p></SpotlightCard>
      <SpotlightCard as="section" className="panel"><h2>Baselines and limits</h2><p>The no-op returns its input. The oracle reverses the ledger. The rule-based baseline was hand-written by the benchmark author with knowledge of the corruption types it must undo (for example the exact junk characters and mojibake patterns), so it is closer to an upper bound for hand-written rules. The LLM prompts deliberately contain no such hints, so this is not a like-for-like comparison.</p>
        <p>A separate schema-only <strong>Generic baseline</strong> (written only from column types, ranges, enums, and canonical formats without knowledge of corruption recipes; added after the main evaluation and not tuned on any seed) is evaluated on the same fresh seeds <code>2001–2020</code>. Known limitation: <code>generic_baseline</code> is idempotent in only 30 of 180 cases (left unchanged for v1; scheduled for v1.1 fix and re-evaluation on new frozen seeds <code>3001–3020</code>). Synthetic defects and fixed conversion rules simplify real data.</p></SpotlightCard>
      <SpotlightCard as="section" className="panel"><h2>Evaluation integrity &amp; frozen seeds</h2>
        <p><strong>Final v1 evaluation. LLM coverage is partial.</strong> Recordings use free-tier models, one generation per cell, and are frozen for v1. No like-for-like comparison between prompt v1 and v2 is possible because models and datasets differ.</p>
        <p>Development and prompt tuning used only dev seeds <code>23</code> and <code>77</code> (never held-out seeds or the answer key). An interim held-out run on seeds <code>1001–1020</code> revealed deprecated pandas 1.x syntax, destructive nulling, and a non-idempotency bug in the rule-based baseline (88/180 idempotent because deduplication ran before numeric imputation).</p>
        <p>Seeds <code>1001–1020</code> were archived as <em>interim, already seen</em>, and a fresh set of 20 held-out seeds (<code>2001–2020</code>, SHA-256 <code>188c823a…42c7910</code>) was frozen in commit <code>a259bde</code> before evaluating the fixed baseline and Prompt v2. Future work (not run for v1): investigating whether <code>gemini-3.6-flash</code> timeouts reflect a thinking model needing a longer timeout (unconfirmed hypothesis), and evaluating a future Prompt v3 (handling invalid dates without <code>try/except</code>) on new fresh seeds <code>3001–3020</code> frozen beforehand.</p></SpotlightCard>
      <SpotlightCard as="section" className="panel"><h2>Prompt v2 (<code>pandas-clean-v2</code>)</h2>
        <p>Authored after observing Prompt v1 failures on dev seeds <code>23</code> and <code>77</code>. It specifies the exact Python 3.13.2 / pandas 2.3.3 / NumPy 2.2.5 runtime, AST sandbox rules, a generic pandas 2.x cheat sheet, the data dictionary (types, ranges, enums, canonical formats, keys, unit columns), and an 18-row corrupted dev sample — with no benchmark-specific corruption hints, no ledger, and no truth.</p>
        <details><summary>View exact <code>prompts/pandas-clean-v2.md</code> template</summary><pre><code>{`Write one plain Python function \`def clean(df):\` that returns a cleaned pandas DataFrame.

ENVIRONMENT & AST SANDBOX CONSTRAINTS:
- Runtime: Python 3.13.2, pandas 2.3.3, NumPy 2.2.5.
- Allowed imports ONLY: pandas, numpy, re, math, datetime, string, collections, unicodedata.
- No I/O, no network, no printing, no dunder attributes, no nested \`def\`, no \`try/except\`, no type annotations or default arguments on \`clean(df)\`.
- Module scope may contain ONLY imports and \`def clean(df):\`. Return plain Python source alone (no prose).

PANDAS 2.3 COMPATIBILITY CHEAT SHEET:
- Use \`Series.between(low, high, inclusive="both")\` — NEVER \`inclusive=True\` or \`inclusive=False\`.
- Never use \`DataFrame.append\` (removed in pandas 2.x).
- Use \`groupby(...).transform(...)\` cleanly without deprecated arguments.
- Preserve valid original offsets when parsing mixed-offset timestamps, and avoid \`errors="coerce"\` where it would erase valid values.

CLEANING RULES:
- Work on \`df = df.copy()\`. Preserve the input index, row order, and row count except for exact or clearly duplicate rows (keep the first occurrence); do NOT delete original rows unless clearly duplicate.
- Fix whitespace, encoding, and case problems in text and categorical fields.
- Check that values fit their column's valid domain, range, pattern, and canonical format (ISO \`YYYY-MM-DD\` for dates, ISO-8601 with offset preserved for timestamps).
- Use the data dictionary's unit columns where present.
- Do NOT replace unparseable or out-of-range values with NaN/None unless no repair is possible (nulls are not schema-valid).
- Make \`clean(df)\` strictly idempotent: \`clean(clean(df)).equals(clean(df))\`.`}</code></pre></details></SpotlightCard>
      <SpotlightCard as="section" className="panel"><h2>Runtime and sources</h2><p>Pyodide 0.29.4 runs Python 3.13.2 with pandas 2.3.3 and NumPy 2.2.5. The frontend uses Vite 8.4.0 and React 19.2.0. The same Python benchmark powers shipped examples and live runs.</p>
        <p><a href="/notices/SOURCES.txt">Runtime source information</a> · <a href="/notices/Pyodide-LICENSE.txt">Pyodide license notices</a></p></SpotlightCard>
    </div>
  </>;
}

function App() {
  const [current, setCurrent] = useState(() => readRoute(location.hash));
  const [index, setIndex] = useState<ReplayIndex>();
  const [evalSummary, setEvalSummary] = useState<EvalSummary>();
  const [indexError, setIndexError] = useState(false);
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    let refreshing = false;
    const onControllerChange = () => {
      if (refreshing) return;
      refreshing = true;
      location.reload();
    };
    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
    navigator.serviceWorker.register("/sw.js").then((reg) => {
      if (reg.waiting) setWaitingWorker(reg.waiting);
      reg.addEventListener("updatefound", () => {
        const next = reg.installing;
        if (!next) return;
        next.addEventListener("statechange", () => {
          if (next.state === "installed" && navigator.serviceWorker.controller) {
            setWaitingWorker(next);
          }
        });
      });
    }).catch(() => {});
    return () => navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
  }, []);
  useEffect(() => {
    function change() {
      const next = readRoute(location.hash);
      setCurrent((previous) => {
        if (previous.page !== next.page) window.scrollTo(0, 0);
        return next;
      });
    }
    addEventListener("hashchange", change);
    const abort = new AbortController();
    fetch("/replays/index.json", { signal: abort.signal }).then((response) => {
      if (!response.ok) throw new Error("Replay index unavailable");
      return response.json() as Promise<ReplayIndex>;
    }).then(setIndex).catch(() => { if (!abort.signal.aborted) setIndexError(true); });
    fetch("/replays/eval-summary.json", { signal: abort.signal }).then((response) => {
      if (!response.ok) return undefined;
      return response.json() as Promise<EvalSummary>;
    }).then((data) => { if (data) setEvalSummary(data); }).catch(() => {});
    return () => { abort.abort(); removeEventListener("hashchange", change); };
  }, []);
  const { page, config } = current;
  return <>
    <ChaosGridBackground />
    <div className="app-shell">
      <a href="#main" className="skip" onClick={(event) => { event.preventDefault(); document.getElementById("main")?.focus(); }}>Skip to content</a>
      <Header page={page} />
      {waitingWorker && (
        <div className="notice" role="status" aria-live="polite">
          <strong>Update available.</strong> A newer cached version of Data Chaos Lab is ready.{" "}
          <button className="button secondary" onClick={() => waitingWorker.postMessage({ type: "SKIP_WAITING" })}>
            Reload to update
          </button>
        </div>
      )}
      <main id="main" tabIndex={-1}>
        <div key={page} className="page-frame">
          {page === "home" && <Home index={index} />}
          {page === "methodology" && <Methodology />}
          {index && page === "lab" && <Lab config={config} index={index} />}
          {index && page === "leaderboard" && <Leaderboard index={index} evalSummary={evalSummary} />}
          {index && page === "break" && <BreakIt config={config} index={index} />}
          {!index && page !== "methodology" && <p className="notice" role={indexError ? "alert" : "status"}>
            {indexError ? "Could not load the replay index. Reload the page to try again." : "Loading the replay index…"}
          </p>}
        </div>
      </main>
      <footer><div><a className="brand" href={route("home")}><Mark /> Data Chaos Lab</a><span>Synthetic data. Reproducible runs.</span></div></footer>
    </div>
  </>;
}

createRoot(document.getElementById("root")!).render(<App />);
