import { useMemo, useState } from "react";
import { agents, levels, percent, randomSeed, route } from "./model";
import type { Agent, Config, EvalSummary, Kind, ReplayIndex, Summary } from "./model";
import type { useLive } from "./useLive";

type SeriesItem = {
  id: string;
  label: string;
  color: string;
  dash: string;
  isLlm: boolean;
  source: "dev-replay" | "held-out-2001-2020" | "live";
  points: { name: string; value: number | null; detail?: string }[];
};

const SERIES_COLORS: Record<string, { color: string; dash: string }> = {
  baseline: { color: "#cbf480", dash: "" },
  generic_baseline: { color: "#6ee7b7", dash: "8 4" },
  noop: { color: "#ffcf84", dash: "5 5" },
  oracle: { color: "#c9b4fa", dash: "2 4" },
  llm_v2: { color: "#7dd3fc", dash: "" },
  llm_v1: { color: "#38bdf8", dash: "6 3" },
};

function InteractiveCurve({ xLabels, series, hasLive }: { xLabels: string[]; series: SeriesItem[]; hasLive: boolean }) {
  const [tip, setTip] = useState<{ label: string; xName: string; value: number; detail?: string; x: number; y: number } | null>(null);
  const width = 760;
  const height = 260;
  const left = 56;
  const right = width - 24;
  const top = 18;
  const bottom = height - 42;
  const xPos = (i: number) => left + ((right - left) * i) / Math.max(1, xLabels.length - 1);
  const yPos = (val: number) => bottom - (bottom - top) * Math.max(0, Math.min(1, val));

  return (
    <figure className="curve">
      <div className="curve-wrap">
        <svg viewBox={`0 0 ${width} ${height}`} className="curve-svg" role="img" aria-label="Cell Repair F1 degradation curve across chaos intensities">
          {[0, 0.25, 0.5, 0.75, 1].map((tick) => (
            <g key={tick}>
              <line x1={left} y1={yPos(tick)} x2={right} y2={yPos(tick)} stroke="#2e3b33" strokeWidth={1} />
              <text x={left - 10} y={yPos(tick) + 4} textAnchor="end" fill="#b8c6bc" fontSize="11" fontFamily="ui-monospace, monospace">
                {`${Math.round(tick * 100)}%`}
              </text>
            </g>
          ))}
          {xLabels.map((name, i) => (
            <text key={name} x={xPos(i)} y={bottom + 20} textAnchor="middle" fill="#b8c6bc" fontSize="11.5" fontFamily="ui-monospace, monospace">
              {name}
            </text>
          ))}
          <text x={14} y={(top + bottom) / 2} textAnchor="middle" fill="#b8c6bc" fontSize="11" transform={`rotate(-90 14 ${(top + bottom) / 2})`}>
            Cell Repair F1
          </text>
          <text x={(left + right) / 2} y={height - 4} textAnchor="middle" fill="#b8c6bc" fontSize="11">
            {hasLive ? "Scaled corruption intensity (% of selected recipe)" : "Chaos preset (calm → rough → brutal)"}
          </text>
          {series.map((s) => {
            const coords = s.points
              .map((p, i) => (p.value !== null ? { x: xPos(i), y: yPos(p.value), name: p.name, value: p.value, detail: p.detail } : null))
              .filter((c): c is NonNullable<typeof c> => c !== null);
            if (!coords.length) return null;
            const d = coords.map((c, i) => `${i === 0 ? "M" : "L"} ${c.x} ${c.y}`).join(" ");
            return (
              <g key={s.id}>
                <path d={d} fill="none" stroke={s.color} strokeWidth={2.4} strokeDasharray={s.dash} strokeLinejoin="round" strokeLinecap="round" />
                {coords.map((c) => (
                  <circle key={`${s.id}-${c.name}`} cx={c.x} cy={c.y} r={5} fill={s.color} stroke="#0c1010" strokeWidth={1.6}
                    tabIndex={0} className="curve-point"
                    aria-label={`${s.label} at ${c.name}: ${percent(c.value)}`}
                    onMouseEnter={() => setTip({ label: s.label, xName: c.name, value: c.value, detail: c.detail, x: c.x, y: c.y })}
                    onMouseLeave={() => setTip(null)}
                    onFocus={() => setTip({ label: s.label, xName: c.name, value: c.value, detail: c.detail, x: c.x, y: c.y })}
                    onBlur={() => setTip(null)} />
                ))}
              </g>
            );
          })}
        </svg>
        {tip && (
          <div className="curve-tooltip" role="status">
            <strong>{tip.label}</strong> · {tip.xName}: <code>{percent(tip.value)}</code>
            {tip.detail && <small>{tip.detail}</small>}
          </div>
        )}
      </div>
      <figcaption className="curve-legend">
        {series.map((s) => (
          <span key={s.id} className="legend-item">
            <i style={{ background: s.color }} /> {s.label}
            {s.source === "held-out-2001-2020" && <small>(2001–2020 mean)</small>}
          </span>
        ))}
      </figcaption>
      <p className="axis-note">
        <strong>Axis note:</strong> Y-axis shows Cell Repair F1 (0%–100%, higher is better).{" "}
        {hasLive
          ? "X-axis scales each enabled corruptor linearly from 0% to 100% of your selected recipe (live Pyodide sweep, drawn progressively)."
          : "X-axis compares the three shipped presets (calm, rough, brutal). Dev replays come from the selected seed; generic baseline and recorded LLMs show held-out 2001–2020 dataset means from latest.json."}
      </p>
    </figure>
  );
}

export function BreakIt({
  config,
  index,
  evalSummary,
  live,
  Controls,
  Corruptions,
  LiveStatus,
}: {
  config: Config;
  index: ReplayIndex;
  evalSummary?: EvalSummary;
  live: ReturnType<typeof useLive>;
  Controls: React.ComponentType<{ config: Config; index: ReplayIndex; onChange(c: Config): void; disabled: boolean }>;
  Corruptions: React.ComponentType<{ config: Config; index: ReplayIndex; change(c: Config): void; disabled: boolean }>;
  LiveStatus: React.ComponentType<{ live: ReturnType<typeof useLive> }>;
}) {
  const [result, setResult] = useState<{ key: string; runs: Summary[] }>();
  const selected = config.level === "custom" ? config.intensity! : index.presets[config.level];
  const sweep = [0, 25, 50, 75, 100];
  const sweepAgents: Agent[] = ["baseline", "generic_baseline", "noop", "oracle"];
  const sweepConfigs = useMemo(
    () => sweep.flatMap((step) => sweepAgents.map((agent): Config => ({
      ...config, agent, level: "custom",
      intensity: Object.fromEntries(index.kinds.map((kind) => [kind, Math.round((selected[kind] * step) / 100)])) as Record<Kind, number>,
    }))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [config, selected, index.kinds],
  );
  const key = route("break", config);
  const hasLive = result?.key === key && result.runs.length > 0;
  const presets = useMemo(
    () => index.runs.filter((run) => run.config.dataset === config.dataset && run.config.seed === config.seed),
    [index.runs, config.dataset, config.seed],
  );

  const { xLabels, series } = useMemo(() => {
    if (hasLive && result) {
      const labelsList = sweep.map((s) => `${s}%`);
      const liveSeries: SeriesItem[] = sweepAgents.map((agent) => {
        const style = SERIES_COLORS[agent];
        return {
          id: agent,
          label: agents[agent],
          color: style.color,
          dash: style.dash,
          isLlm: false,
          source: "live",
          points: sweep.map((step, sIdx) => {
            const slice = result.runs.slice(sIdx * sweepAgents.length, (sIdx + 1) * sweepAgents.length);
            const match = slice.find((r) => r.config.agent === agent);
            return {
              name: `${step}%`,
              value: match ? match.scores.repair_f1 : null,
              detail: match ? `Recovery ${percent(match.scores.recovery_rate)}, damage ${percent(match.scores.damage_rate)}` : undefined,
            };
          }),
        };
      });
      return { xLabels: labelsList, series: liveSeries };
    }

    const labelsList = [...levels];
    const items: SeriesItem[] = [];
    for (const agent of ["baseline", "noop", "oracle"] as const) {
      const style = SERIES_COLORS[agent];
      const pts = levels.map((lvl) => {
        const match = presets.find((r) => r.config.level === lvl && r.config.agent === agent);
        return {
          name: lvl,
          value: match ? match.scores.repair_f1 : null,
          detail: match ? `Dev replay seed ${config.seed} · recovery ${percent(match.scores.recovery_rate)}` : undefined,
        };
      });
      if (pts.some((p) => p.value !== null)) {
        items.push({ id: agent, label: agents[agent], color: style.color, dash: style.dash, isLlm: false, source: "dev-replay", points: pts });
      }
    }

    // Add generic_baseline & any recorded LLM cleaner with held-out level stats for this dataset
    if (evalSummary) {
      for (const row of evalSummary.rows) {
        if (row.id === "oracle" || row.id === "baseline" || row.id === "noop") continue;
        const lvlStats = row.byDatasetLevel?.[config.dataset];
        if (!lvlStats) continue;
        const pts = levels.map((lvl) => {
          const stat = lvlStats[lvl];
          return {
            name: lvl,
            value: stat ? stat.mean : null,
            detail: stat ? `Held-out 2001–2020 mean (range ${percent(stat.min)}–${percent(stat.max)})` : undefined,
          };
        });
        if (!pts.some((p) => p.value !== null)) continue;
        const isGeneric = row.id === "generic_baseline";
        const style = isGeneric
          ? SERIES_COLORS.generic_baseline
          : row.promptVersion === "pandas-clean-v2"
            ? SERIES_COLORS.llm_v2
            : SERIES_COLORS.llm_v1;
        items.push({
          id: row.id,
          label: isGeneric ? agents.generic_baseline : `${row.label} (${row.promptVersion === "pandas-clean-v2" ? "v2" : "v1"})`,
          color: style.color,
          dash: style.dash,
          isLlm: !isGeneric,
          source: "held-out-2001-2020",
          points: pts,
        });
      }
    }

    return { xLabels: labelsList, series: items };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasLive, result, presets, evalSummary, config.dataset, config.seed]);

  const startLiveSweep = () => {
    const progressive: Summary[] = [];
    setResult({ key, runs: [] });
    live.run(
      sweepConfigs,
      false,
      (runs) => setResult({ key, runs: runs as Summary[] }),
      undefined,
      (stepResult) => {
        progressive.push(stepResult as Summary);
        setResult({ key, runs: [...progressive] });
      },
    );
  };

  const change = (next: Config) => { location.hash = route("break", next); };

  const exportSweepCsv = () => {
    const header = ["intensity", ...series.map((s) => `"${s.label.replace(/"/g, '""')}"`)].join(",");
    const rows = xLabels.map((xName, i) => [
      xName,
      ...series.map((s) => {
        const val = s.points[i]?.value;
        return val == null ? "" : val.toFixed(4);
      }),
    ].join(","));
    const url = URL.createObjectURL(new Blob([[header, ...rows].join("\n") + "\n"], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `chaoslab-break-${config.dataset}-${config.seed}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return <>
    <div className="page-heading">
      <span className="page-eyebrow">Stress Testing</span>
      <h1 className="blur-reveal">Break It</h1>
      <p className="blur-reveal-delay">Compare the three presets; run the live sweep for finer intensity steps.</p>
    </div>
    <Controls config={config} index={index} onChange={change} disabled={live.busy} />
    <Corruptions config={config} index={index} change={change} disabled={live.busy} />
    <div className="lab-actions">
      <div className="mode" role="status" aria-live="polite"><i /> {hasLive ? (live.busy ? `Live sweep (${result.runs.length}/${sweepConfigs.length} runs)` : "Live sweep") : "Static preset comparison (replay)"}</div>
      <div className="actions">
        {config.level === "custom" && (
          <button type="button" className="button secondary" disabled={live.busy} onClick={() => change({ ...config, level: "rough", intensity: undefined })}>
            Reset to rough preset
          </button>
        )}
        <button type="button" className="button secondary" disabled={live.busy} onClick={() => change({ ...config, seed: randomSeed() })}>Random seed</button>
        <button type="button" className="button secondary" disabled={series.length === 0} onClick={exportSweepCsv}>Export CSV</button>
        <button className="button primary" disabled={live.busy} onClick={startLiveSweep}>Run live sweep</button>
      </div>
    </div>
    <LiveStatus live={live} />
    {series.length > 0 ? (
      <section className="panel result-table">
        <h2>Repair F1 by intensity</h2>
        <p className="sub-caption">{hasLive
          ? "Each point scales the selected corruption intensities live in Pyodide (drawn progressively as each cleaner finishes)."
          : "Precomputed replay scores for the available presets, plus held-out 2001–2020 dataset means for generic baseline and recorded LLMs."}</p>
        <InteractiveCurve xLabels={xLabels} series={series} hasLive={hasLive} />
        <div className="overflow" tabIndex={0} aria-label="Repair F1 by intensity table">
          <table>
            <thead><tr><th>Intensity</th>{series.map((s) => <th key={s.id}>{s.label}</th>)}</tr></thead>
            <tbody>{xLabels.map((xName, i) => <tr key={xName}><th scope="row">{xName}</th>
              {series.map((s) => {
                const score = s.points[i]?.value ?? null;
                return <td key={s.id}>{percent(score)}{score !== null && <meter aria-label={`${s.label} at ${xName}`} value={score} min={0} max={1} />}</td>;
              })}
            </tr>)}</tbody>
          </table>
        </div>
      </section>
    ) : <p className="notice">Pick a shipped seed or run a live sweep for this configuration.</p>}
  </>;
}
