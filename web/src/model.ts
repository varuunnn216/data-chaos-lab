export const datasets = {
  orders: { name: "Orders", icon: "orders", subject: "Commerce", about: "Purchases, customers, currencies, and order histories." },
  sensors: { name: "Sensors", icon: "sensors", subject: "Telemetry", about: "Device readings, temperatures, time zones, and battery levels." },
  catalog: { name: "Catalog", icon: "catalog", subject: "Inventory", about: "Product listings, weights, dimensions, and release dates." },
} as const;

export const agents = { baseline: "Rule-based cleaner", noop: "No-op", oracle: "Oracle" } as const;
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
export type EvalRow = {
  id: string;
  label: string;
  promptVersion: string;
  coveredDatasets: string | null;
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
export const replayKey = (cfg: Config) => [cfg.dataset, cfg.seed, cfg.level, cfg.agent].join("-");
export const keyOf = (row: number, col: number) => `${row}:${col}`;
export const renderCell = (value: unknown) =>
  value == null ? "∅" : typeof value === "number"
    ? new Intl.NumberFormat("en", { maximumFractionDigits: 4, useGrouping: false }).format(value)
    : String(value);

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

export function summarize(runs: Summary[]) {
  return (Object.keys(agents) as Agent[]).map((agent) => {
    const group = runs.filter((run) => run.config.agent === agent);
    const aggregate = (key: "repair_f1" | "recovery_rate" | "damage_rate" | "net_score") => {
      if (!group.length) return null;
      const values = group.map((run) => run.scores[key]);
      return { mean: values.reduce((total, value) => total + value, 0) / values.length,
        min: Math.min(...values), max: Math.max(...values) };
    };
    return { agent, group, f1: aggregate("repair_f1"), recovery: aggregate("recovery_rate"),
      damage: aggregate("damage_rate"), net: aggregate("net_score") };
  }).sort((left, right) => (right.f1?.mean ?? -1) - (left.f1?.mean ?? -1));
}
