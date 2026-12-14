import { describe, expect, it } from "vitest";
import {
  buildChangeItems, cellState, changedColumnIndices, computeCellScrollPosition, computeMinimapBuckets,
  coveragePillClass, evalRowState, filterAndSortEvalRows, filterChangeItems, formatDurationMs,
  inferChangeKind, initial, keyOf, labels, pageTitle, percent, prepareDiff, primaryKeyReason,
  randomSeed, readRoute, renderCell, replayKey, resolveEvalMetrics, route, runToCsv,
  sanitizeWorkerError, searchChangeItems, shortStatusBadge, summarize, summarizeChangeCounts,
  tokenizeInlineCode, visibleDiffRows,
} from "./model";
import { formatCountValue } from "./bits";
import type { Config, EvalRow, Kind, Run, Summary } from "./model";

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

describe("formatters: inline code, status badges, and primary key reason", () => {
  it("tokenizes backtick-delimited inline code without leaking raw backticks", () => {
    const tokens = tokenizeInlineCode("Raises `ValueError` in `Series.between()`");
    expect(tokens).toEqual([
      { type: "text", value: "Raises " },
      { type: "code", value: "ValueError" },
      { type: "text", value: " in " },
      { type: "code", value: "Series.between()" },
    ]);
  });

  it("maps long status strings to short badge labels with full tooltips", () => {
    expect(shortStatusBadge("attempted, failed: infrastructure")).toEqual({
      label: "infra failure",
      full: "attempted, failed: infrastructure",
    });
    expect(shortStatusBadge("paused_budget")).toEqual({
      label: "budget paused",
      full: "paused_budget",
    });
  });

  it("explains why primary key validity failed", () => {
    const dupRun = {
      cleanRows: 100,
      scores: { valid_primary_keys: false, output_rows: 104, retained_truth_rows: 100 },
    } as Pick<Run, "scores" | "cleanRows">;
    expect(primaryKeyReason(dupRun).label).toBe("Invalid");
    expect(primaryKeyReason(dupRun).reason).toBe("duplicate keys remain");

    const okRun = {
      cleanRows: 100,
      scores: { valid_primary_keys: true, output_rows: 100, retained_truth_rows: 100 },
    } as Pick<Run, "scores" | "cleanRows">;
    expect(primaryKeyReason(okRun).label).toBe("Valid");
  });
});

describe("changes feed and both-axes scroll-to-change", () => {
  const feedRun = {
    columns: ["order_id", "email", "order_date", "amount"],
    dirty: [
      [0, "ORD-1", "a@b.com", "2024-01-01", 10],
      [1, "ORD-2", " bad@b.com ", "01/02/2024", null],
      [2, "ORD-3", "c@b.com", "2024-01-03", 999999],
      [10, "ORD-1", "a@b.com", "2024-01-01", 10],
    ],
    cleaned: [
      [0, "ORD-1", "a@b.com", "2024-01-01", 10],
      [1, "ORD-2", "bad@b.com", "2024-01-02", 15],
      [2, "ORD-3", "c@b.com", "2024-01-03", 20],
    ],
    injected: [[1, 1], [1, 2], [1, 3], [2, 3]],
    statuses: [[1, 1, "fixed"], [1, 2, "fixed"], [1, 3, "missed"], [2, 3, "damaged"]],
    duplicates: [10],
  } as unknown as Run;

  it("builds change items with row, column, before->after, kindTag, and status", () => {
    const items = buildChangeItems(feedRun, [0, 1, 2, 10]);
    expect(items.length).toBe(5);
    expect(items.some((i) => i.column === "order_date" && i.status === "fixed" && i.kindTag === "Date / timestamp")).toBe(true);
    expect(items.some((i) => i.rowId === 10 && i.kindTag === "Duplicate row" && i.status === "fixed")).toBe(true);
  });

  it("filters change items by status and kind", () => {
    const items = buildChangeItems(feedRun, [0, 1, 2, 10]);
    expect(filterChangeItems(items, "damaged", "all")).toHaveLength(1);
    expect(filterChangeItems(items, "all", "Duplicate row")).toHaveLength(1);
    expect(filterChangeItems(items, "fixed", "Date / timestamp")).toHaveLength(1);
  });

  it("identifies changed column indices and computes both-axes scroll coordinates", () => {
    expect(changedColumnIndices(feedRun)).toEqual([1, 2, 3]);
    const pos = computeCellScrollPosition(12, 3, [164, 260, 190, 164], 52, 72, 480);
    expect(pos.top).toBe(624);
    expect(pos.left).toBeGreaterThan(0);
    const origin = computeCellScrollPosition(0, 0, [164, 260], 52, 72, 480);
    expect(origin).toEqual({ top: 0, left: 0 });
  });

  it("returns empty array when change feed filters match nothing", () => {
    const items = buildChangeItems(feedRun, [0, 1, 2, 10]);
    expect(filterChangeItems(items, "damaged", "Duplicate row")).toEqual([]);
  });
});

describe("leaderboard filtering and sorting", () => {
  const rows: EvalRow[] = [
    {
      id: "baseline", label: "Rule-based baseline", category: "deterministic", promptVersion: "deterministic",
      coveredDatasets: "orders, sensors", datasetsList: ["orders", "sensors"], note: null, hasRecording: true,
      trials: 180, uniqueCases: 180, ok: 180, agentFailures: 0, infraFailures: 0,
      f1: { mean: 0.346, min: 0.28, max: 0.43 }, recovery: { mean: 0.28, min: 0.22, max: 0.34 },
      damage: { mean: 0, min: 0, max: 0 }, idempotent: "180/180",
    },
    {
      id: "groq-v2", label: "Groq gpt-oss-20b", category: "llm", promptVersion: "pandas-clean-v2",
      coveredDatasets: "sensors, catalog", datasetsList: ["sensors", "catalog"], note: null, hasRecording: true,
      trials: 120, uniqueCases: 120, ok: 120, agentFailures: 0, infraFailures: 0,
      f1: { mean: 0.014, min: 0, max: 0.055 }, recovery: { mean: 0.02, min: 0, max: 0.09 },
      damage: { mean: 0.0003, min: 0, max: 0.002 }, idempotent: "104/120",
    },
  ];

  it("filters by category, dataset, and prompt version and sorts by F1", () => {
    expect(filterAndSortEvalRows(rows, "llm", "all", "all", "f1", "desc").map((r) => r.id)).toEqual(["groq-v2"]);
    expect(filterAndSortEvalRows(rows, "all", "orders", "all", "f1", "desc").map((r) => r.id)).toEqual(["baseline"]);
    expect(filterAndSortEvalRows(rows, "all", "all", "all", "f1", "asc").map((r) => r.id)).toEqual(["groq-v2", "baseline"]);
  });
});

describe("page titles", () => {
  it("returns distinct, branded document titles for every route", () => {
    expect(pageTitle("home")).toContain("Data Chaos Lab");
    expect(pageTitle("lab")).toBe("The Lab · Data Chaos Lab");
    expect(pageTitle("leaderboard")).toBe("Leaderboard · Data Chaos Lab");
    expect(pageTitle("break")).toBe("Break It · Data Chaos Lab");
    expect(pageTitle("methodology")).toBe("Methodology · Data Chaos Lab");
  });
});

describe("change kind inference and status badge edge cases", () => {
  it("classifies duplicate, null, date, numeric, category, and text edits", () => {
    expect(inferChangeKind("email", "a", "a", true)).toBe("Duplicate row");
    expect(inferChangeKind("email", "∅", "a@b.com", false)).toBe("Missing / null");
    expect(inferChangeKind("timestamp", "2024-01-01", "2024-01-01T00:00Z", false)).toBe("Date / timestamp");
    expect(inferChangeKind("unit_price", "12.5", "12.5", false)).toBe("Numeric / unit");
    expect(inferChangeKind("status", "SHIPPED", "shipped", false)).toBe("Category / enum");
    expect(inferChangeKind("email", "a@b.com", "a@b.com", false)).toBe("Text / schema");
  });

  it("handles compound and unknown recording statuses cleanly", () => {
    expect(shortStatusBadge("paused_budget / failed")).toEqual({
      label: "paused / failed",
      full: "paused_budget / failed",
    });
    expect(shortStatusBadge("custom_state")).toEqual({
      label: "custom_state",
      full: "custom_state",
    });
  });
});

describe("CSV export and per-dataset metric resolution", () => {
  it("serializes cleaned rows to RFC-4180 escaped CSV", () => {
    const csv = runToCsv({
      columns: ["name", "note", "amount"],
      cleaned: [
        [0, 'Alice, "A"', null, 42.5],
        [1, "Bob", "line1\nline2", 10],
      ],
    });
    expect(csv).toBe('row_id,name,note,amount\n0,"Alice, ""A""",,42.5\n1,Bob,"line1\nline2",10\n');
  });

  it("resolves overall, per-dataset, and missing-dataset leaderboard metrics", () => {
    const row: EvalRow = {
      id: "baseline", label: "Baseline", category: "deterministic", promptVersion: "deterministic",
      coveredDatasets: "orders", datasetsList: ["orders"], note: null, hasRecording: true,
      trials: 180, uniqueCases: 180, ok: 180, agentFailures: 0, infraFailures: 0,
      f1: { mean: 0.346, min: 0.28, max: 0.43 }, recovery: null, damage: null, idempotent: "180/180",
      byDataset: {
        orders: { trials: 60, uniqueCases: 60, ok: 60, agentFailures: 0, f1: { mean: 0.31, min: 0.28, max: 0.35 }, recovery: null, damage: null, idempotent: "60/60" },
      },
    };
    expect(resolveEvalMetrics(row, "all").trials).toBe(180);
    expect(resolveEvalMetrics(row, "orders").f1?.mean).toBe(0.31);
    expect(resolveEvalMetrics(row, "sensors").f1).toBeNull();
  });
});

describe("changes feed search", () => {
  const sampleItems = [
    { key: "1:1", rowId: 1, rowIndex: 0, colIndex: 1, column: "email", before: " bad@b.com ", after: "bad@b.com", status: "fixed" as const, kindTag: "Text / schema" },
    { key: "42:2", rowId: 42, rowIndex: 1, colIndex: 2, column: "order_date", before: "01/02/2024", after: "2024-01-02", status: "fixed" as const, kindTag: "Date / timestamp" },
  ];

  it("returns all items when query is empty or whitespace", () => {
    expect(searchChangeItems(sampleItems, "")).toHaveLength(2);
    expect(searchChangeItems(sampleItems, "   ")).toHaveLength(2);
  });

  it("matches case-insensitively across row ID, column name, and before/after values", () => {
    expect(searchChangeItems(sampleItems, "42").map((i) => i.key)).toEqual(["42:2"]);
    expect(searchChangeItems(sampleItems, "EMAIL").map((i) => i.key)).toEqual(["1:1"]);
    expect(searchChangeItems(sampleItems, "2024-01-02").map((i) => i.key)).toEqual(["42:2"]);
    expect(searchChangeItems(sampleItems, "missing-token")).toEqual([]);
  });
});

describe("change status count summaries", () => {
  it("counts all change feed statuses accurately", () => {
    const items = [
      { key: "1:0", rowId: 1, rowIndex: 0, colIndex: 0, column: "a", before: "x", after: "y", status: "fixed" as const, kindTag: "Text / schema" },
      { key: "2:0", rowId: 2, rowIndex: 1, colIndex: 0, column: "a", before: "x", after: "x", status: "missed" as const, kindTag: "Text / schema" },
      { key: "3:0", rowId: 3, rowIndex: 2, colIndex: 0, column: "a", before: "x", after: "z", status: "damaged" as const, kindTag: "Text / schema" },
      { key: "4:0", rowId: 4, rowIndex: 3, colIndex: 0, column: "a", before: "x", after: "x", status: "fixed" as const, kindTag: "Text / schema" },
    ];
    expect(summarizeChangeCounts(items)).toEqual({ all: 4, fixed: 2, missed: 1, damaged: 1, injected: 0 });
  });

  it("returns zero counts for an empty change feed", () => {
    expect(summarizeChangeCounts([])).toEqual({ all: 0, fixed: 0, missed: 0, damaged: 0, injected: 0 });
  });
});

describe("duration formatting and inline code edge cases", () => {
  it("formats sub-second, multi-second, null, and invalid durations", () => {
    expect(formatDurationMs(310.24)).toBe("310.2 ms");
    expect(formatDurationMs(1425)).toBe("1.43 s");
    expect(formatDurationMs(0)).toBe("0.0 ms");
    expect(formatDurationMs(null)).toBe("—");
    expect(formatDurationMs(undefined)).toBe("—");
    expect(formatDurationMs(-5)).toBe("—");
  });

  it("handles plain text without backticks in tokenizeInlineCode", () => {
    expect(tokenizeInlineCode("No inline code here")).toEqual([{ type: "text", value: "No inline code here" }]);
    expect(tokenizeInlineCode("")).toEqual([]);
  });
});

describe("random seed and changed-column edge cases", () => {
  it("generates bounded positive integer seeds", () => {
    for (let i = 0; i < 20; i++) {
      const seed = randomSeed(500);
      expect(Number.isInteger(seed)).toBe(true);
      expect(seed).toBeGreaterThanOrEqual(1);
      expect(seed).toBeLessThanOrEqual(500);
    }
  });

  it("returns an empty array from changedColumnIndices when nothing changed", () => {
    expect(changedColumnIndices({ columns: ["a", "b"], statuses: [], injected: [] })).toEqual([]);
  });
});

describe("minimap density buckets", () => {
  it("distributes change items across buckets, tracks damage flags, and normalizes ratios", () => {
    const items = [
      { rowIndex: 0, status: "fixed" as const },
      { rowIndex: 1, status: "fixed" as const },
      { rowIndex: 9, status: "damaged" as const },
    ];
    const buckets = computeMinimapBuckets(items, 10, 5);
    expect(buckets).toHaveLength(5);
    expect(buckets[0]).toEqual({ idx: 0, count: 2, ratio: 1, hasDamage: false });
    expect(buckets[4]).toEqual({ idx: 4, count: 1, ratio: 0.5, hasDamage: true });
    expect(buckets[2]).toEqual({ idx: 2, count: 0, ratio: 0, hasDamage: false });
  });

  it("handles an empty item list safely with zero counts", () => {
    const buckets = computeMinimapBuckets([], 100, 4);
    expect(buckets).toHaveLength(4);
    expect(buckets.every((b) => b.count === 0 && b.ratio === 0 && !b.hasDamage)).toBe(true);
  });
});
