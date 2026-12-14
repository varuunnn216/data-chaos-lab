import { createRoot } from "react-dom/client";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import {
  agents, datasets, formatDurationMs, initial, labels, levels, pageTitle, percent,
  primaryKeyReason, randomSeed, readRoute, replayKey, route, runToCsv,
} from "./model";
import type { Agent, Config, Dataset, EvalSummary, Kind, Page, ReplayIndex, Run } from "./model";
import { useLive } from "./useLive";
import type { LiveStage } from "./useLive";
import { ChaosGridBackground, CountUp, handleSpotlightMove, SpotlightCard } from "./bits";
import { Diff } from "./diff";
import { Leaderboard } from "./leaderboard";
import { BreakIt } from "./breakIt";
import { Methodology } from "./methodology";
import "./style.css";

const nav: [Page, string][] = [["lab", "Lab"], ["leaderboard", "Leaderboard"], ["break", "Break It"], ["methodology", "Methodology"]];
const PIPELINE_STEPS: { id: LiveStage; label: string }[] = [
  { id: "download", label: "Download runtime" },
  { id: "boot", label: "Start Python" },
  { id: "corrupt", label: "Corrupt" },
  { id: "clean", label: "Clean" },
  { id: "score", label: "Score" },
];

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

function FindingsStrip({ evalSummary }: { evalSummary?: EvalSummary }) {
  if (!evalSummary) return null;
  const baseline = evalSummary.rows.find((r) => r.id === "baseline");
  const generic = evalSummary.rows.find((r) => r.id === "generic_baseline");
  const llmRows = evalSummary.rows.filter((r) => (r.category ?? (r.promptVersion === "deterministic" ? "deterministic" : "llm")) === "llm");
  const totalAgentFails = llmRows.reduce((sum, r) => sum + r.agentFailures, 0);
  const llmScored = llmRows.filter((r) => r.f1 !== null);
  const bestLlm = llmScored.sort((a, b) => (b.f1?.mean ?? 0) - (a.f1?.mean ?? 0))[0];

  return (
    <section className="findings" aria-labelledby="findings-heading">
      <div className="section-head">
        <div>
          <h2 id="findings-heading">What this shows</h2>
          <p>Computed directly from frozen v1 evaluation results (<code>evals/results/latest.json</code>, seeds <code>{evalSummary.seeds[0]}–{evalSummary.seeds[evalSummary.seeds.length - 1]}</code>).</p>
        </div>
      </div>
      <div className="card-grid">
        <SpotlightCard as="article" className="panel finding-card">
          <span className="finding-kicker">Deterministic baselines</span>
          <h3>{percent(baseline?.f1?.mean ?? null)} vs {percent(generic?.f1?.mean ?? null)} F1</h3>
          <p>Author-written <code>baseline</code> reaches {percent(baseline?.f1?.mean ?? null)} mean F1 ({baseline?.idempotent ?? "—"} idempotent) while schema-only <code>generic_baseline</code> scores {percent(generic?.f1?.mean ?? null)} ({generic?.idempotent ?? "—"} idempotent).</p>
          <a className="sub-link" href="#leaderboard">Inspect held-out table →</a>
        </SpotlightCard>
        <SpotlightCard as="article" className="panel finding-card">
          <span className="finding-kicker finding-llm">Free-tier LLMs · partial</span>
          <h3>{totalAgentFails} agent crashes · {evalSummary.shameCategories.length} failure modes</h3>
          <p>Across {evalSummary.totalTrials.toLocaleString("en")} sandbox trials ({evalSummary.uniqueCasesTotal} unique cases), best scored LLM recording reached {percent(bestLlm?.f1?.mean ?? null)} mean F1 ({bestLlm?.label ?? "—"}), while crashes hit deprecated APIs and invalid dates.</p>
          <a className="sub-link" href="#leaderboard">View Hall of Shame →</a>
        </SpotlightCard>
        <SpotlightCard as="article" className="panel finding-card">
          <span className="finding-kicker">Safety &amp; damage</span>
          <h3>{percent(baseline?.damage?.mean ?? null)} baseline damage</h3>
          <p>Both deterministic baselines kept collateral damage at {percent(baseline?.damage?.mean ?? null)} across {baseline?.ok ?? 0} cases, whereas <code>generic_baseline</code> needs a v1.1 fix for idempotency ({generic?.idempotent ?? "—"}).</p>
          <a className="sub-link" href="#methodology">Read methodology &amp; limits →</a>
        </SpotlightCard>
      </div>
      <p className="findings-caveat">
        <strong>Caveats:</strong> {evalSummary.status} {evalSummary.caveat} Author-written baseline is closer to an upper bound and is not like-for-like with LLM prompts; <code>generic_baseline</code> was added after the main evaluation without tuning and is idempotent in {generic?.idempotent ?? "30/180"} cases.
      </p>
    </section>
  );
}

function Home({ index, evalSummary }: { index?: ReplayIndex; evalSummary?: EvalSummary }) {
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
        <div className="preview-head"><div><Mark type="orders" /><span id="preview-title">Orders replay</span></div><span className="tag">Static replay · Rough</span></div>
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

    <FindingsStrip evalSummary={evalSummary} />

    <section className="datasets" aria-labelledby="dataset-heading">
      <div className="section-head"><div><h2 id="dataset-heading">Choose a dataset</h2><p>Each synthetic dataset has a clean reference table and an exact, reversible ledger of injected defects.</p></div></div>
      <div className="card-grid">{Object.entries(datasets).map(([key, item]) => {
        const rows = index?.runs.find((run) => run.config.dataset === key)?.cleanRows;
        return <a className="dataset-card panel spotlight" key={key} href={route("lab", { ...initial, dataset: key as Dataset })} onMouseMove={handleSpotlightMove}>
          <div className="card-top"><Mark type={item.icon} /><span>{item.subject}</span></div>
          <h3>{item.name}</h3><p>{item.about}</p>
          {rows && <span className="row-count">{rows.toLocaleString("en")} source rows · open replay →</span>}
        </a>;
      })}</div>
    </section>
    <div className="notice"><strong>Live execution is optional.</strong> Static replays and the leaderboard load immediately with zero Python runtime download. Selecting <em>Run live</em> downloads the self-hosted Pyodide runtime on demand (<strong>13.0 MiB</strong> transfer; cached by a versioned service worker for repeat visits). You can cancel while it loads.</div>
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
  if (phase.kind !== "loading" && phase.kind !== "running") return null;
  const currentStage: LiveStage = phase.stage;
  const activeIdx = PIPELINE_STEPS.findIndex((s) => s.id === currentStage);
  return (
    <div className="live-status panel" role="status" aria-live="polite">
      <div className="pipeline-body">
        <ol className="step-pipeline" aria-label="Live execution steps">
          {PIPELINE_STEPS.map((step, i) => {
            const state = i < activeIdx ? "done" : i === activeIdx ? "active" : "todo";
            return (
              <li key={step.id} className={`step-node step-${state}`}>
                <span className="step-num" aria-hidden="true">{state === "done" ? "✓" : i + 1}</span>
                <span>{step.label}</span>
              </li>
            );
          })}
        </ol>
        {phase.kind === "loading" && phase.stage === "download" && (
          <div className="pipeline-progress">
            <progress aria-label="Runtime download" max={phase.total || 1} value={phase.total ? phase.loaded : undefined} />
            {phase.total > 0 && <span>{(phase.loaded / 1048576).toFixed(1)} / {(phase.total / 1048576).toFixed(1)} MiB verified Pyodide assets</span>}
          </div>
        )}
        {phase.kind === "loading" && phase.stage === "boot" && (
          <span className="pipeline-detail">Initializing Python 3.13.2 + pandas 2.3.3 in WebAssembly (~70 MiB heap)…</span>
        )}
        {phase.kind === "running" && (
          <div className="pipeline-progress">
            {phase.count > 1 && <progress aria-label="Sweep progress" max={phase.count} value={phase.index + 1} />}
            <span>{phase.count > 1 ? `Run ${phase.index + 1} of ${phase.count}` : "Running in isolated WebAssembly worker"} · stage: {currentStage}</span>
          </div>
        )}
      </div>
      <button type="button" className="button secondary" onClick={live.cancel}>Cancel</button>
    </div>
  );
}

function Scorecard({ run }: { run: Run }) {
  const { scores } = run;
  const pk = primaryKeyReason(run);
  return <>
    <div className="score-grid">
      <SpotlightCard className="panel score headline"><span>Cell Repair F1</span><strong><CountUp value={scores.repair_f1} mode="percent" /></strong><small>2 × Precision × Recall ÷ (Precision + Recall)</small></SpotlightCard>
      <SpotlightCard className="panel score"><span>Precision</span><strong><CountUp value={scores.precision} mode="percent" /></strong><small>Restored ÷ changed &amp; added ({scores.restored_cells.toLocaleString("en")} / {scores.changed_cells.toLocaleString("en")})</small></SpotlightCard>
      <SpotlightCard className="panel score"><span>Recall</span><strong><CountUp value={scores.recovery_rate} mode="percent" /></strong><small>Restored ÷ net corrupted ({scores.restored_cells.toLocaleString("en")} / {scores.injected_cells.toLocaleString("en")})</small></SpotlightCard>
      <SpotlightCard className="panel score"><span>Recovery rate</span><strong><CountUp value={scores.recovery_rate} mode="percent" /></strong><small>{scores.restored_cells.toLocaleString("en")} of {scores.injected_cells.toLocaleString("en")} corrupted cells repaired</small></SpotlightCard>
      <SpotlightCard className="panel score"><span>Collateral damage</span><strong><CountUp value={scores.damage_rate} mode="percent" /></strong><small>{scores.damaged_cells.toLocaleString("en")} originally correct cells damaged</small></SpotlightCard>
      <SpotlightCard className="panel score"><span>Net score</span><strong><CountUp value={scores.net_score} mode="decimal" /></strong><small>100 × (recovery − damage)</small></SpotlightCard>
    </div>
    <details className="panel metrics"><summary>Additional metrics</summary>
      <dl>
        <div><dt>Precision</dt><dd>{percent(scores.precision)}</dd></div>
        <div><dt>Duplicate precision / recall</dt><dd>{percent(scores.duplicate_precision)} / {percent(scores.duplicate_recall)}</dd></div>
        <div><dt>Schema validity</dt><dd>{percent(scores.schema_validity)}</dd></div>
        <div>
          <dt title={pk.tooltip}>Primary key validity <span className="info-badge" tabIndex={0} title={pk.tooltip} aria-label={pk.tooltip}>?</span></dt>
          <dd className={scores.valid_primary_keys ? "" : "dd-warn"} title={pk.tooltip}>
            {pk.label}{!scores.valid_primary_keys && <span className="pk-reason"> ({pk.reason})</span>}
          </dd>
        </div>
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

function download(run: Run) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(run)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${replayKey(run.config)}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function downloadCsv(run: Run) {
  const url = URL.createObjectURL(new Blob([runToCsv(run)], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${replayKey(run.config)}-cleaned.csv`;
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
  const [codeCopied, setCodeCopied] = useState(false);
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
      <div className="actions">{replayKey(config) !== replayKey(initial) && (
        <button className="button secondary" onClick={() => change(initial)} disabled={live.busy}>Reset defaults</button>
      )}
        <button className="button secondary" onClick={() => change({ ...config, seed: randomSeed() })} disabled={live.busy}>Random seed</button>
        <button className="button secondary" onClick={copy}>Copy share link</button>
        <button className="button secondary" disabled={!run} onClick={() => run && download(run)}>Export JSON</button>
        <button className="button secondary" disabled={!run} onClick={() => run && downloadCsv(run)}>Export CSV</button>
        <button className="button primary" disabled={live.busy}
          onClick={() => live.run([config], true, ([result]) => setLiveRun(result as Run), import.meta.env.MODE === "test" ? fixtureForTests() : undefined)}>Run live</button>
      </div>
    </div>
    {share && <p role="status">{share}</p>}
    <LiveStatus live={live} />
    {error && <p className="message error" role="alert">{error}</p>}
    {run ? <>
      <Scorecard run={run} /><Diff key={`${key}-${run === liveRun}`} run={run} />
      <details className="panel code"><summary>Cleaner code and plan</summary>
        <div className="code-head">
          <div><p>{run.plan}</p><p>Recorded cleaner runtime {formatDurationMs(run.runtimeMs)}</p></div>
          <button type="button" className="button secondary" onClick={() => {
            navigator.clipboard?.writeText(run.code).then(() => {
              setCodeCopied(true);
              setTimeout(() => setCodeCopied(false), 1800);
            }).catch(() => {});
          }}>{codeCopied ? "Copied code" : "Copy code"}</button>
        </div>
        <pre><code>{run.code}</code></pre>
        <p className="code-note">Library source as shipped in the <code>chaoslab</code> package.</p></details>
    </> : !error && <p className="notice" role="status">{match ? "Loading static replay…" : "This configuration has no static replay. Select Run live to generate and score it."}</p>}
  </>;
}

function BreakItPage({ config, index, evalSummary }: { config: Config; index: ReplayIndex; evalSummary?: EvalSummary }) {
  const live = useLive();
  return <BreakIt config={config} index={index} evalSummary={evalSummary} live={live} Controls={Controls} Corruptions={Corruptions} LiveStatus={LiveStatus} />;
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
  useEffect(() => {
    document.title = pageTitle(page);
  }, [page]);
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
          {page === "home" && <Home index={index} evalSummary={evalSummary} />}
          {page === "methodology" && <Methodology evalSummary={evalSummary} />}
          {index && page === "lab" && <Lab config={config} index={index} />}
          {index && page === "leaderboard" && <Leaderboard index={index} evalSummary={evalSummary} />}
          {index && page === "break" && <BreakItPage config={config} index={index} evalSummary={evalSummary} />}
          {!index && page !== "methodology" && <p className="notice" role={indexError ? "alert" : "status"}>
            {indexError ? "Could not load the replay index. Reload the page to try again." : "Loading the replay index…"}
          </p>}
        </div>
      </main>
      <footer>
        <div className="footer-inner">
          <div className="footer-brand">
            <a className="brand" href={route("home")}><Mark /> Data Chaos Lab</a>
            <span className="footer-privacy">No data leaves your browser.</span>
          </div>
          <div className="footer-links">
            <a href="https://github.com/varuunnn216/data-chaos-lab" target="_blank" rel="noopener noreferrer">GitHub</a>
            <a href="https://github.com/varuunnn216/data-chaos-lab/blob/main/LICENSE" target="_blank" rel="noopener noreferrer">MIT License</a>
            <a href="https://varun-singh-portfolio.vercel.app" target="_blank" rel="noopener noreferrer">Varun Singh Portfolio ↗</a>
          </div>
        </div>
      </footer>
    </div>
  </>;
}

createRoot(document.getElementById("root")!).render(<App />);
