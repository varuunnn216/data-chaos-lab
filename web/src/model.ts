export const datasets = {
  orders: { name: "Orders", icon: "orders", subject: "Commerce", about: "Purchases, customers, currencies, and order histories." },
  sensors: { name: "Sensors", icon: "sensors", subject: "Telemetry", about: "Device readings, temperatures, time zones, and battery levels." },
  catalog: { name: "Catalog", icon: "catalog", subject: "Inventory", about: "Product listings, weights, dimensions, and release dates." },
} as const;

export const agents = {
  baseline: "Rule-based cleaner",
  generic_baseline: "Generic baseline (schema-only)",
  noop: "No-op",
  oracle: "Oracle",
} as const;
export const levels = ["calm", "rough", "brutal"] as const;
export const labels = {
  exact_duplicate: "Exact duplicates", near_duplicate: "Near duplicates", missing: "Missing values",
  mixed_units: "Mixed units", category_typo: "Category typos", date_format: "Date formats",
  numeric_outlier: "Numeric outliers", text_junk: "Text junk", invalid: "Invalid values", swap: "Swapped columns",
} as const;

export type Dataset = keyof typeof datasets;
export type Agent = keyof typeof agents;
export type Level = typeof levels[number] | "custom";
export type Kind = keyof typeof labels;
export type Page = "home" | "lab" | "leaderboard" | "break" | "methodology";
export type Config = { dataset: Dataset; seed: number; agent: Agent; level: Level; intensity?: Record<Kind, number> };
export type Status = "fixed" | "missed" | "damaged";
export type Cell = string | number | boolean | null;
export type Row = [number, ...Cell[]];
export type Scores = {
  repair_f1: number; precision: number; recovery_rate: number; damage_rate: number; net_score: number;
  restored_cells: number; injected_cells: number; changed_cells: number; damaged_cells: number;
  duplicate_precision: number | null; duplicate_recall: number | null; duplicate_count: number;
  per_type: Partial<Record<Kind, { injected: number; restored: number; damaged_in_affected_rows: number; correct_in_affected_rows: number }>>;
  schema_validity: number | null; valid_primary_keys: boolean; retained_truth_rows: number; output_rows: number;
};
export type Summary = { config: Config; scores: Scores; runtimeMs: number; dirtyRows: number; cleanRows: number; idempotent: boolean };
export type Run = Summary & {
  columns: string[]; dirty: Row[]; cleaned: Row[]; injected: [number, number][];
  statuses: [number, number, Status][]; duplicates: number[]; code: string; plan: string;
};
export type ReplayIndex = { runs: Summary[]; presets: Record<typeof levels[number], Record<Kind, number>>; kinds: Kind[]; seeds: number[] };
export type StatBounds = { mean: number; min: number; max: number };
export type DatasetEvalStats = {
  trials: number;
  uniqueCases: number;
  ok: number;
  agentFailures: number;
  f1: StatBounds | null;
  recovery: StatBounds | null;
  damage: StatBounds | null;
  idempotent: string | null;
};
export type EvalRow = {
  id: string;
  label: string;
  category?: "deterministic" | "llm";
  promptVersion: string;
  coveredDatasets: string | null;
  datasetsList?: Dataset[];
  note: string | null;
  hasRecording: boolean;
  trials: number;
  uniqueCases: number;
  ok: number;
  agentFailures: number;
  infraFailures: number;
  f1: StatBounds | null;
  recovery: StatBounds | null;
  damage: StatBounds | null;
  idempotent: string | null;
  schemaValidity?: number | null;
  validPrimaryKeys?: string | null;
  dupPrecision?: number | null;
  dupRecall?: number | null;
  meanRuntimeMs?: number | null;
  byDataset?: Partial<Record<Dataset, DatasetEvalStats>>;
  byDatasetLevel?: Partial<Record<Dataset, Partial<Record<typeof levels[number], StatBounds>>>>;
};
export type CoverageRow = {
  model: string;
  promptVersion: string;
  datasets: Record<Dataset, string>;
};
export type ShameCategory = {
  category: string;
  recordings: number;
  trialsOrAttempts: string;
  model?: string;
  cause?: string;
  codeSnippet?: string;
  replayConfig?: Config | null;
  detail: string;
};
export type EvalSummary = {
  status: string;
  caveat: string;
  baselineDisclosure: string;
  seeds: number[];
  seedsSha256: string | null;
  uniqueCasesTotal: number;
  totalTrials: number;
  rows: EvalRow[];
  coverage: CoverageRow[];
  shameCategories: ShameCategory[];
};
export const initial: Config = { dataset: "orders", seed: 77, level: "rough", agent: "baseline" };
export const percent = (value: number | null) => value === null ? "—" : `${(value * 100).toFixed(1)}%`;
export const formatDurationMs = (ms: number | null | undefined) => {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return "—";
  return ms >= 1000 ? `${(ms / 1000).toFixed(2)} s` : `${ms.toFixed(1)} ms`;
};
export const replayKey = (cfg: Config) => [cfg.dataset, cfg.seed, cfg.level, cfg.agent].join("-");
export const keyOf = (row: number, col: number) => `${row}:${col}`;
export const renderCell = (value: unknown) =>
  value == null ? "∅" : typeof value === "number"
    ? new Intl.NumberFormat("en", { maximumFractionDigits: 4, useGrouping: false }).format(value)
    : String(value);

export type InlineToken = { type: "text" | "code"; value: string };
export function tokenizeInlineCode(input: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  const regex = /`([^`]+)`/g;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(input)) !== null) {
    if (match.index > last) tokens.push({ type: "text", value: input.slice(last, match.index) });
    tokens.push({ type: "code", value: match[1] });
    last = match.index + match[0].length;
  }
  if (last < input.length) tokens.push({ type: "text", value: input.slice(last) });
  return tokens;
}

export function shortStatusBadge(status: string): { label: string; full: string } {
  const full = status;
  if (status === "attempted, failed: infrastructure") return { label: "infra failure", full };
  if (status === "paused_budget / failed") return { label: "paused / failed", full };
  if (status === "paused_budget") return { label: "budget paused", full };
  if (status === "no recording") return { label: "no recording", full };
  if (status === "clean") return { label: "clean", full: "clean recording evaluated" };
  return { label: status, full };
}

export function primaryKeyReason(run: Pick<Run, "scores" | "cleanRows">): { label: string; reason: string; tooltip: string } {
  const tooltip = "Checks that the cleaned table has non-null, unique primary keys matching the schema's key column without leftover duplicate IDs.";
  if (run.scores.valid_primary_keys) {
    return { label: "Valid", reason: "All primary keys are unique and non-null.", tooltip };
  }
  if (run.scores.output_rows > run.scores.retained_truth_rows) {
    return { label: "Invalid", reason: "duplicate keys remain", tooltip };
  }
  if (run.scores.retained_truth_rows < run.cleanRows) {
    return { label: "Invalid", reason: "missing or null keys", tooltip };
  }
  return { label: "Invalid", reason: "duplicate or invalid keys remain", tooltip };
}

export function evalRowState(row: Pick<EvalRow, "hasRecording" | "ok" | "agentFailures">): "no recording" | "agent failed" | "ok" {
  if (!row.hasRecording) return "no recording";
  if (row.ok === 0 && row.agentFailures > 0) return "agent failed";
  return "ok";
}

export function coveragePillClass(status: string): string {
  if (status === "clean") return "pill pill-clean";
  if (status === "no recording") return "pill pill-none";
  if (status.includes("infrastructure") || status.startsWith("infra_failed") || status === "paused_budget") return "pill pill-warn";
  if (status.includes("failed")) return "pill pill-fail";
  return "pill pill-warn";
}

export function prepareDiff(run: Pick<Run, "statuses" | "injected" | "duplicates" | "dirty" | "cleaned">) {
  const status = new Map(run.statuses.map(([row, col, state]) => [keyOf(row, col), state]));
  const injected = new Set(run.injected.map(([row, col]) => keyOf(row, col)));
  const duplicates = new Set(run.duplicates);
  const original = new Map(run.dirty.map((row) => [row[0], row.slice(1)]));
  const repaired = new Map(run.cleaned.map((row) => [row[0], row.slice(1)]));
  const ids = [...new Set([...original.keys(), ...repaired.keys()])];
  const markedRows = new Set([...run.statuses.map(([id]) => id), ...run.injected.map(([id]) => id), ...duplicates]);
  return { status, injected, duplicates, original, repaired, ids, markedRows };
}

export function visibleDiffRows(ids: number[], markedRows: Set<number>, markedOnly: boolean) {
  return markedOnly ? ids.filter((id) => markedRows.has(id)) : ids;
}

export function changedColumnIndices(run: Pick<Run, "columns" | "statuses" | "injected">): number[] {
  const cols = new Set<number>();
  for (const [, col] of run.statuses) cols.add(col);
  for (const [, col] of run.injected) cols.add(col);
  return [...cols].filter((c) => c >= 0 && c < run.columns.length).sort((a, b) => a - b);
}

export type ChangeFeedStatus = Status | "injected";
export type ChangeItem = {
  key: string;
  rowId: number;
  rowIndex: number;
  colIndex: number;
  column: string;
  before: string;
  after: string;
  status: ChangeFeedStatus;
  kindTag: string;
};

export function inferChangeKind(column: string, before: string, after: string, isDuplicate: boolean): string {
  if (isDuplicate) return "Duplicate row";
  if (before === "∅" || after === "∅") return "Missing / null";
  if (/date|timestamp|time/i.test(column)) return "Date / timestamp";
  if (/unit|currency|weight|temp|price|amount|qty|quantity|battery|humidity/i.test(column)) return "Numeric / unit";
  if (/status|category|country|region|tier/i.test(column)) return "Category / enum";
  return "Text / schema";
}

export function buildChangeItems(run: Run, shownRowIds: number[]): ChangeItem[] {
  const { status, injected, duplicates, original, repaired } = prepareDiff(run);
  const rowIndexMap = new Map(shownRowIds.map((id, idx) => [id, idx]));
  const items: ChangeItem[] = [];
  const seen = new Set<string>();

  for (const rowId of shownRowIds) {
    const rowIndex = rowIndexMap.get(rowId) ?? 0;
    const dirtyRow = original.get(rowId);
    const cleanRow = repaired.get(rowId);
    if (duplicates.has(rowId)) {
      const k = `dup:${rowId}`;
      seen.add(k);
      items.push({
        key: k,
        rowId,
        rowIndex,
        colIndex: 0,
        column: run.columns[0] ?? "row",
        before: dirtyRow ? renderCell(dirtyRow[0]) : "Duplicate row",
        after: cleanRow ? renderCell(cleanRow[0]) : "Removed",
        status: cleanRow ? "missed" : "fixed",
        kindTag: "Duplicate row",
      });
    }
    for (let col = 0; col < run.columns.length; col++) {
      const k = keyOf(rowId, col);
      const cellSt = status.get(k);
      const isInj = injected.has(k);
      if (!cellSt && !isInj) continue;
      if (seen.has(k)) continue;
      seen.add(k);
      const before = dirtyRow ? renderCell(dirtyRow[col]) : "—";
      const after = cleanRow ? renderCell(cleanRow[col]) : "Removed";
      const column = run.columns[col];
      items.push({
        key: k,
        rowId,
        rowIndex,
        colIndex: col,
        column,
        before,
        after,
        status: cellSt ?? "injected",
        kindTag: inferChangeKind(column, before, after, false),
      });
    }
  }
  return items;
}

export function filterChangeItems(
  items: ChangeItem[],
  statusFilter: ChangeFeedStatus | "all",
  kindFilter: string,
): ChangeItem[] {
  return items.filter((item) => {
    if (statusFilter !== "all" && item.status !== statusFilter) return false;
    if (kindFilter !== "all" && item.kindTag !== kindFilter) return false;
    return true;
  });
}

export function searchChangeItems(items: ChangeItem[], query: string): ChangeItem[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return items;
  return items.filter((item) =>
    String(item.rowId).includes(needle)
    || item.column.toLowerCase().includes(needle)
    || item.before.toLowerCase().includes(needle)
    || item.after.toLowerCase().includes(needle),
  );
}

export function summarizeChangeCounts(items: ChangeItem[]): Record<ChangeFeedStatus | "all", number> {
  const counts: Record<ChangeFeedStatus | "all", number> = {
    all: items.length,
    fixed: 0,
    missed: 0,
    damaged: 0,
    injected: 0,
  };
  for (const item of items) counts[item.status] += 1;
  return counts;
}

export function computeCellScrollPosition(
  rowIndex: number,
  visibleColPos: number,
  colWidths: number[],
  rowHeight: number,
  stickyIdWidth = 66,
  viewportWidth = 560,
): { top: number; left: number } {
  const top = Math.max(0, rowIndex * rowHeight);
  let colLeft = 0;
  for (let i = 0; i < visibleColPos; i++) {
    colLeft += colWidths[i] ?? 152;
  }
  const targetWidth = colWidths[visibleColPos] ?? 152;
  const available = Math.max(120, viewportWidth - stickyIdWidth);
  const left = Math.max(0, colLeft - Math.max(0, Math.floor((available - targetWidth) / 2)));
  return { top, left };
}

export function cellState(
  side: 0 | 1,
  rowId: number,
  col: number,
  status: Map<string, Status>,
  injected: Set<string>,
  duplicates: Set<number>,
): Status | "injected" | undefined {
  const key = keyOf(rowId, col);
  return side ? status.get(key) : injected.has(key) || duplicates.has(rowId) ? "injected" : undefined;
}

export type EvalSortKey = "label" | "f1" | "recovery" | "damage" | "trials";
export function resolveEvalMetrics(row: EvalRow, datasetFilter: Dataset | "all") {
  if (datasetFilter === "all" || !row.byDataset) {
    return {
      trials: row.trials,
      uniqueCases: row.uniqueCases,
      ok: row.ok,
      agentFailures: row.agentFailures,
      f1: row.f1,
      recovery: row.recovery,
      damage: row.damage,
      idempotent: row.idempotent,
    };
  }
  const sub = row.byDataset[datasetFilter];
  if (!sub) {
    return {
      trials: 0,
      uniqueCases: 0,
      ok: 0,
      agentFailures: 0,
      f1: null,
      recovery: null,
      damage: null,
      idempotent: null,
    };
  }
  return sub;
}

export function filterAndSortEvalRows(
  rows: EvalRow[],
  categoryFilter: "all" | "deterministic" | "llm",
  datasetFilter: Dataset | "all",
  promptFilter: "all" | "deterministic" | "pandas-clean-v2" | "pandas-clean-v1",
  sortKey: EvalSortKey,
  sortDir: "asc" | "desc",
): EvalRow[] {
  const filtered = rows.filter((row) => {
    const cat = row.category ?? (row.promptVersion === "deterministic" ? "deterministic" : "llm");
    if (categoryFilter !== "all" && cat !== categoryFilter) return false;
    if (promptFilter !== "all" && row.promptVersion !== promptFilter) return false;
    if (datasetFilter !== "all") {
      const dsList = row.datasetsList ?? (row.coveredDatasets ? row.coveredDatasets.split(",").map((s) => s.trim()) : []);
      if (!dsList.includes(datasetFilter)) return false;
    }
    return true;
  });
  const mult = sortDir === "asc" ? 1 : -1;
  return [...filtered].sort((a, b) => {
    const ma = resolveEvalMetrics(a, datasetFilter);
    const mb = resolveEvalMetrics(b, datasetFilter);
    if (sortKey === "label") return mult * a.label.localeCompare(b.label);
    if (sortKey === "trials") return mult * (ma.trials - mb.trials);
    const va = sortKey === "f1" ? (ma.f1?.mean ?? -1) : sortKey === "recovery" ? (ma.recovery?.mean ?? -1) : (ma.damage?.mean ?? -1);
    const vb = sortKey === "f1" ? (mb.f1?.mean ?? -1) : sortKey === "recovery" ? (mb.recovery?.mean ?? -1) : (mb.damage?.mean ?? -1);
    return mult * (va - vb);
  });
}

export function sanitizeWorkerError(error: unknown, fallback = "The cleaner could not complete this run."): string {
  if (error instanceof Error && error.message && !error.message.includes("Traceback")) {
    return error.message;
  }
  return fallback;
}

function hasKey<T extends object>(record: T, value: string | null): value is Extract<keyof T, string> {
  return value !== null && Object.hasOwn(record, value);
}

export function readRoute(hash: string): { page: Page; config: Config } {
  const [path, query] = hash.slice(1).split("?");
  const page = (["lab", "leaderboard", "break", "methodology"] as const).find((value) => value === path) ?? "home";
  const data = new URLSearchParams(query);
  const dataset = data.get("dataset"), agent = data.get("agent"), level = data.get("level");
  const rawSeed = data.get("seed");
  const seed = rawSeed && /^\d+$/.test(rawSeed) ? Number(rawSeed) : initial.seed;
  const config: Config = {
    dataset: hasKey(datasets, dataset) ? dataset : initial.dataset,
    agent: hasKey(agents, agent) ? agent : initial.agent,
    seed: Number.isSafeInteger(seed) && seed <= 0xffffffff ? seed : initial.seed,
    level: [...levels, "custom"].find((item) => item === level) as Level ?? initial.level,
  };
  if (config.level === "custom") {
    const values = (data.get("intensity") ?? "").split(",").map(Number);
    const keys = Object.keys(labels) as Kind[];
    if (values.length !== keys.length || values.some((value) => !Number.isInteger(value) || value < 0 || value > 100)) {
      config.level = initial.level;
    } else {
      config.intensity = Object.fromEntries(keys.map((key, index) => [key, values[index]])) as NonNullable<Config["intensity"]>;
    }
  }
  return { page, config };
}

export function route(page: Page, config = initial) {
  if (page !== "lab" && page !== "break") return page === "home" ? "#home" : `#${page}`;
  const query = new URLSearchParams({
    dataset: config.dataset, seed: String(config.seed), level: config.level, agent: config.agent,
  });
  if (config.level === "custom" && config.intensity) {
    query.set("intensity", (Object.keys(labels) as Kind[]).map((kind) => config.intensity![kind]).join(","));
  }
  return `#${page}?${query}`;
}

export function pageTitle(page: Page): string {
  const titles: Record<Page, string> = {
    home: "Data Chaos Lab · In-Browser Data-Cleaning Benchmark",
    lab: "The Lab · Data Chaos Lab",
    leaderboard: "Leaderboard · Data Chaos Lab",
    break: "Break It · Data Chaos Lab",
    methodology: "Methodology · Data Chaos Lab",
  };
  return titles[page];
}

function escapeCsvCell(value: unknown): string {
  if (value == null) return "";
  const str = String(value);
  return /[",\r\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

export function runToCsv(run: Pick<Run, "columns" | "cleaned">): string {
  const header = ["row_id", ...run.columns].map(escapeCsvCell).join(",");
  const rows = run.cleaned.map((row) => row.map(escapeCsvCell).join(","));
  return [header, ...rows].join("\n") + "\n";
}

export function randomSeed(max = 999_999): number {
  const bound = Math.max(1, Math.min(0xffffffff, Math.floor(max)));
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return (buf[0] % bound) + 1;
  }
  return Math.floor(Math.random() * bound) + 1;
}

export type MinimapBucket = { idx: number; count: number; ratio: number; hasDamage: boolean };

export function computeMinimapBuckets(
  items: Pick<ChangeItem, "rowIndex" | "status">[],
  totalRows: number,
  buckets = 48,
): MinimapBucket[] {
  const size = Math.max(1, Math.floor(buckets));
  const counts = new Array<number>(size).fill(0);
  const hasDamage = new Array<boolean>(size).fill(false);
  const total = Math.max(1, totalRows);
  for (const item of items) {
    const b = Math.min(size - 1, Math.max(0, Math.floor((item.rowIndex / total) * size)));
    counts[b] += 1;
    if (item.status === "damaged") hasDamage[b] = true;
  }
  const maxCount = Math.max(1, ...counts);
  return counts.map((count, idx) => ({ idx, count, ratio: count / maxCount, hasDamage: hasDamage[idx] }));
}

export function summarize(runs: Summary[]) {
  const baseAgents: Agent[] = ["baseline", "noop", "oracle"];
  const list: Agent[] = runs.some((r) => r.config.agent === "generic_baseline")
    ? [...baseAgents, "generic_baseline"]
    : baseAgents;
  return list.map((agent) => {
    const group = runs.filter((run) => run.config.agent === agent);
    const aggregate = (key: "repair_f1" | "recovery_rate" | "damage_rate" | "net_score") => {
      if (!group.length) return null;
      const values = group.map((run) => run.scores[key]);
      return {
        mean: values.reduce((total, value) => total + value, 0) / values.length,
        min: Math.min(...values), max: Math.max(...values),
      };
    };
    return {
      agent, group, f1: aggregate("repair_f1"), recovery: aggregate("recovery_rate"),
      damage: aggregate("damage_rate"), net: aggregate("net_score"),
    };
  }).sort((left, right) => (right.f1?.mean ?? -1) - (left.f1?.mean ?? -1));
}
