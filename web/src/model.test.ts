import { describe, expect, it } from "vitest";
import {
  cellState, coveragePillClass, evalRowState, initial, keyOf, labels, percent, prepareDiff, readRoute,
  renderCell, replayKey, route, sanitizeWorkerError, summarize, visibleDiffRows,
} from "./model";
import { formatCountValue } from "./bits";
import type { Config, Kind, Run, Summary } from "./model";

describe("share routes", () => {
  it("round-trips shipped replays", () => {
    const config: Config = { dataset: "sensors", seed: 23, level: "brutal", agent: "oracle" };
    expect(readRoute(route("lab", config))).toEqual({ page: "lab", config });
    expect(replayKey(config)).toBe("sensors-23-brutal-oracle");
  });

  it("round-trips custom intensity on break page", () => {
    const intensity = Object.fromEntries(Object.keys(labels).map((key, index) => [key, index])) as Record<Kind, number>;
    const config: Config = { ...initial, level: "custom", intensity };
    expect(readRoute(route("break", config))).toEqual({ page: "break", config });
  });

  it("rejects prototype-pollution keys and negative seeds", () => {
    expect(readRoute("#lab?dataset=__proto__&seed=-1&level=custom&agent=toString").config).toEqual(initial);
    expect(readRoute("#unknown").page).toBe("home");
  });

  it("handles empty hash and bare page routes", () => {
    expect(readRoute("")).toEqual({ page: "home", config: initial });
    expect(readRoute("#leaderboard")).toEqual({ page: "leaderboard", config: initial });
    expect(readRoute("#methodology")).toEqual({ page: "methodology", config: initial });
    expect(route("home")).toBe("#home");
    expect(route("leaderboard")).toBe("#leaderboard");
  });

  it("rejects seeds above uint32 max or non-integer seeds", () => {
    expect(readRoute("#lab?seed=4294967296").config.seed).toBe(initial.seed);
    expect(readRoute("#lab?seed=12.5").config.seed).toBe(initial.seed);
    expect(readRoute("#lab?seed=NaN").config.seed).toBe(initial.seed);
    expect(readRoute("#lab?seed=0").config.seed).toBe(0);
    expect(readRoute("#lab?seed=4294967295").config.seed).toBe(4294967295);
  });

  it("falls back to initial level when custom intensity count is wrong", () => {
    const parsed = readRoute("#lab?level=custom&intensity=1,2,3");
    expect(parsed.config.level).toBe(initial.level);
    expect(parsed.config.intensity).toBeUndefined();
  });

  it("falls back to initial level when custom intensity is out of 0..100 or non-integer", () => {
    const tooHigh = Array(10).fill(101).join(",");
    const fractional = Array(10).fill(5.5).join(",");
    expect(readRoute(`#lab?level=custom&intensity=${tooHigh}`).config.level).toBe(initial.level);
    expect(readRoute(`#lab?level=custom&intensity=${fractional}`).config.level).toBe(initial.level);
  });

  it("accepts boundary 0 and 100 custom intensities", () => {
    const boundary = [0, 100, 0, 100, 0, 100, 0, 100, 0, 100].join(",");
    const parsed = readRoute(`#lab?level=custom&intensity=${boundary}`);
    expect(parsed.config.level).toBe("custom");
    expect(parsed.config.intensity?.exact_duplicate).toBe(0);
    expect(parsed.config.intensity?.near_duplicate).toBe(100);
  });
});

describe("formatting helpers", () => {
  it("formats percentages and null values", () => {
    expect(percent(null)).toBe("—");
    expect(percent(0)).toBe("0.0%");
    expect(percent(0.3456)).toBe("34.6%");
    expect(percent(1)).toBe("100.0%");
  });

  it("renders null and undefined cells as empty-set symbol", () => {
    expect(renderCell(null)).toBe("∅");
    expect(renderCell(undefined)).toBe("∅");
  });

  it("renders numbers without grouping separators and bounded precision", () => {
    expect(renderCell(12345.67891)).toBe("12345.6789");
    expect(renderCell(0)).toBe("0");
    expect(renderCell(-42.5)).toBe("-42.5");
  });

  it("renders strings and booleans verbatim", () => {
    expect(renderCell("USD")).toBe("USD");
    expect(renderCell(true)).toBe("true");
    expect(renderCell("")).toBe("");
  });

  it("builds stable cell lookup keys", () => {
    expect(keyOf(0, 0)).toBe("0:0");
    expect(keyOf(1042, 7)).toBe("1042:7");
  });
});

describe("leaderboard aggregation", () => {
  const mkSummary = (agent: Config["agent"], f1: number, rec: number, dmg: number, net: number): Summary => ({
    config: { ...initial, agent },
    scores: { repair_f1: f1, recovery_rate: rec, damage_rate: dmg, net_score: net } as Summary["scores"],
    runtimeMs: 10,
    dirtyRows: 100,
    cleanRows: 100,
    idempotent: true,
  });

  it("computes mean and bounds separately for each agent", () => {
    const [baseline, ...others] = summarize([mkSummary("baseline", 0.2, 0.4, 0.0, 40), mkSummary("baseline", 0.8, 0.6, 0.1, 50)]);
    expect(baseline.agent).toBe("baseline");
    expect(baseline.f1).toEqual({ mean: 0.5, min: 0.2, max: 0.8 });
    expect(baseline.recovery).toEqual({ mean: 0.5, min: 0.4, max: 0.6 });
    expect(baseline.damage).toEqual({ mean: 0.05, min: 0, max: 0.1 });
    expect(others.every((agent) => agent.f1 === null)).toBe(true);
  });

  it("sorts agents by descending mean F1 with missing agents last", () => {
    const ranked = summarize([
      mkSummary("noop", 0, 0, 0, 0),
      mkSummary("oracle", 1, 1, 0, 100),
      mkSummary("baseline", 0.35, 0.28, 0, 28),
    ]);
    expect(ranked.map((g) => g.agent)).toEqual(["oracle", "baseline", "noop"]);
  });

  it("handles empty run lists without throwing", () => {
    const ranked = summarize([]);
    expect(ranked).toHaveLength(3);
    expect(ranked.every((g) => g.group.length === 0 && g.f1 === null)).toBe(true);
  });
});

describe("diff preparation and cell states", () => {
  const sampleRun: Pick<Run, "statuses" | "injected" | "duplicates" | "dirty" | "cleaned"> = {
    dirty: [
      [0, "O00001", "USD"],
      [1, "O00002", "usd "],
      [2, "O00003", "INR"],
      [10, "O00001", "USD"],
    ],
    cleaned: [
      [0, "O00001", "USD"],
      [1, "O00002", "USD"],
      [2, "O00003", "BAD"],
      [99, "O00099", "USD"],
    ],
    injected: [[1, 1]],
    statuses: [[1, 1, "fixed"], [2, 1, "damaged"]],
    duplicates: [10],
  };

  it("unions dirty and cleaned row IDs preserving order", () => {
    const diff = prepareDiff(sampleRun);
    expect(diff.ids).toEqual([0, 1, 2, 10, 99]);
    expect(diff.original.get(10)).toEqual(["O00001", "USD"]);
    expect(diff.repaired.get(10)).toBeUndefined();
    expect(diff.repaired.get(99)).toEqual(["O00099", "USD"]);
  });

  it("marks rows with statuses, injections, or duplicate IDs", () => {
    const diff = prepareDiff(sampleRun);
    expect([...diff.markedRows].sort((a, b) => a - b)).toEqual([1, 2, 10]);
  });

  it("filters visible rows when changes-only toggle is enabled", () => {
    const diff = prepareDiff(sampleRun);
    expect(visibleDiffRows(diff.ids, diff.markedRows, false)).toEqual([0, 1, 2, 10, 99]);
    expect(visibleDiffRows(diff.ids, diff.markedRows, true)).toEqual([1, 2, 10]);
  });

  it("marks corrupted-side cells as injected for both cell injections and duplicate rows", () => {
    const diff = prepareDiff(sampleRun);
    expect(cellState(0, 0, 1, diff.status, diff.injected, diff.duplicates)).toBeUndefined();
    expect(cellState(0, 1, 1, diff.status, diff.injected, diff.duplicates)).toBe("injected");
    expect(cellState(0, 10, 0, diff.status, diff.injected, diff.duplicates)).toBe("injected");
  });

  it("marks cleaned-side cells with fixed, missed, or damaged statuses", () => {
    const diff = prepareDiff(sampleRun);
    expect(cellState(1, 0, 1, diff.status, diff.injected, diff.duplicates)).toBeUndefined();
    expect(cellState(1, 1, 1, diff.status, diff.injected, diff.duplicates)).toBe("fixed");
    expect(cellState(1, 2, 1, diff.status, diff.injected, diff.duplicates)).toBe("damaged");
  });
});

describe("error state sanitization", () => {
  it("preserves clean user-facing Error messages", () => {
    expect(sanitizeWorkerError(new Error("This run exceeded its memory budget.")))
      .toBe("This run exceeded its memory budget.");
  });

  it("suppresses raw Python tracebacks to avoid leaking internals", () => {
    const err = new Error("Traceback (most recent call last):\n  File \"<packaged cleaner>\", line 4");
    expect(sanitizeWorkerError(err)).toBe("The cleaner could not complete this run.");
  });

  it("returns fallback for non-Error values or empty Error messages", () => {
    expect(sanitizeWorkerError("raw string")).toBe("The cleaner could not complete this run.");
    expect(sanitizeWorkerError(new Error(""))).toBe("The cleaner could not complete this run.");
    expect(sanitizeWorkerError(null, "Custom fallback")).toBe("Custom fallback");
  });
});

describe("held-out leaderboard row states", () => {
  it("reports 'no recording' distinctly when no recording was evaluated", () => {
    expect(evalRowState({ hasRecording: false, ok: 0, agentFailures: 0 })).toBe("no recording");
  });

  it("reports 'agent failed' when a recording exists but all trials failed", () => {
    expect(evalRowState({ hasRecording: true, ok: 0, agentFailures: 60 })).toBe("agent failed");
  });

  it("reports 'ok' when at least one evaluated trial succeeded", () => {
    expect(evalRowState({ hasRecording: true, ok: 120, agentFailures: 0 })).toBe("ok");
  });

  it("maps coverage statuses to distinct semantic pill classes", () => {
    expect(coveragePillClass("clean")).toBe("pill pill-clean");
    expect(coveragePillClass("no recording")).toBe("pill pill-none");
    expect(coveragePillClass("failed")).toBe("pill pill-fail");
    expect(coveragePillClass("failed / paused_budget")).toBe("pill pill-fail");
    expect(coveragePillClass("infra_failed")).toBe("pill pill-warn");
    expect(coveragePillClass("attempted, failed: infrastructure")).toBe("pill pill-warn");
    expect(coveragePillClass("paused_budget")).toBe("pill pill-warn");
  });
});

describe("animated counter formatting", () => {
  it("formats percent, integer, and decimal values consistently", () => {
    expect(formatCountValue(0.3464, "percent")).toBe("34.6%");
    expect(formatCountValue(1234.6, "integer")).toBe("1,235");
    expect(formatCountValue(28.44, "decimal")).toBe("28.4");
  });
});
