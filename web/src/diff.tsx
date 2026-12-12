import { useEffect, useMemo, useRef, useState } from "react";
import type { UIEvent } from "react";
import {
  buildChangeItems, cellState, changedColumnIndices, computeCellScrollPosition,
  filterChangeItems, keyOf, prepareDiff, renderCell, searchChangeItems,
  summarizeChangeCounts, visibleDiffRows,
} from "./model";
import type { ChangeFeedStatus, Run, Status } from "./model";

const names: Record<Status, string> = { fixed: "Fixed", missed: "Missed", damaged: "Damage" };
const marks: Record<Status, string> = { fixed: "✓", missed: "!", damaged: "×" };

function statusLabel(st: ChangeFeedStatus): string {
  if (st === "injected") return "◇ Injected";
  return `${marks[st]} ${names[st]}`;
}

function colWidthPx(col: string): number {
  if (["email", "timestamp", "description"].includes(col)) return 260;
  if (["customer", "product", "sku", "order_date", "release_date"].includes(col)) return 190;
  return 164;
}

export function Diff({ run }: { run: Run }) {
  const [tab, setTab] = useState<"feed" | "grid">("feed");
  const [start, setStart] = useState(0);
  const [feedStart, setFeedStart] = useState(0);
  const [markedOnly, setMarkedOnly] = useState(false);
  const [changedColsOnly, setChangedColsOnly] = useState(false);
  const [filterRevision, setFilterRevision] = useState(0);
  const [statusFilter, setStatusFilter] = useState<ChangeFeedStatus | "all">("all");
  const [kindFilter, setKindFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [changeCursor, setChangeCursor] = useState(0);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [pendingFocusKey, setPendingFocusKey] = useState<string | null>(null);

  const prepared = useMemo(() => prepareDiff(run), [run]);
  const { status, injected, duplicates, original, repaired, ids, markedRows } = prepared;
  const shown = useMemo(() => visibleDiffRows(ids, markedRows, markedOnly), [ids, markedRows, markedOnly]);

  const changedCols = useMemo(() => changedColumnIndices(run), [run]);
  const visibleColIndices = useMemo(() => {
    if (!changedColsOnly || changedCols.length === 0) return run.columns.map((_, i) => i);
    return changedCols;
  }, [changedColsOnly, changedCols, run.columns]);

  const allChanges = useMemo(() => buildChangeItems(run, shown), [run, shown]);
  const gridChanges = useMemo(
    () => allChanges.filter((item) => visibleColIndices.includes(item.colIndex)),
    [allChanges, visibleColIndices],
  );
  const kindOptions = useMemo(() => {
    const set = new Set(allChanges.map((i) => i.kindTag));
    return ["all", ...Array.from(set).sort()];
  }, [allChanges]);
  const filteredFeed = useMemo(
    () => searchChangeItems(filterChangeItems(allChanges, statusFilter, kindFilter), searchQuery),
    [allChanges, statusFilter, kindFilter, searchQuery],
  );
  const statusCounts = useMemo(() => summarizeChangeCounts(allChanges), [allChanges]);

  // Minimap: 48 buckets across all row IDs showing density of changes
  const minimap = useMemo(() => {
    const buckets = 48;
    const counts = new Array<number>(buckets).fill(0);
    const hasDamage = new Array<boolean>(buckets).fill(false);
    const total = Math.max(1, shown.length);
    for (const item of filteredFeed) {
      const b = Math.min(buckets - 1, Math.floor((item.rowIndex / total) * buckets));
      counts[b] += 1;
      if (item.status === "damaged") hasDamage[b] = true;
    }
    const maxCount = Math.max(1, ...counts);
    return counts.map((count, idx) => ({ idx, count, ratio: count / maxCount, hasDamage: hasDamage[idx] }));
  }, [filteredFeed, shown.length]);

  const rowHeight = 52;
  const feedRowHeight = 58;
  const safeStart = Math.min(start, Math.max(0, shown.length - 1));
  const safeFeedStart = Math.min(feedStart, Math.max(0, filteredFeed.length - 1));

  const leftPane = useRef<HTMLDivElement>(null);
  const rightPane = useRef<HTMLDivElement>(null);
  const feedPane = useRef<HTMLDivElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);

  const colWidths = useMemo(
    () => visibleColIndices.map((ci) => colWidthPx(run.columns[ci])),
    [visibleColIndices, run.columns],
  );
  const trackStyle = useMemo(
    () => ({ gridTemplateColumns: `72px ${colWidths.map((w) => `${w}px`).join(" ")}` }),
    [colWidths],
  );

  const scrollGridToCell = (rowIndex: number, colIndex: number, rowId: number) => {
    const visColPos = visibleColIndices.indexOf(colIndex);
    const viewportWidth = rightPane.current?.clientWidth || leftPane.current?.clientWidth || 560;
    const { top, left } = computeCellScrollPosition(rowIndex, Math.max(0, visColPos), colWidths, rowHeight, 72, viewportWidth);
    if (leftPane.current) {
      leftPane.current.scrollTop = top;
      leftPane.current.scrollLeft = left;
    }
    if (rightPane.current) {
      rightPane.current.scrollTop = top;
      rightPane.current.scrollLeft = left;
    }
    setStart(Math.max(0, rowIndex - 2));
    const cellKey = keyOf(rowId, colIndex);
    setActiveKey(cellKey);
    setPendingFocusKey(cellKey);
  };

  // Focus the targeted cell after virtualized render updates
  useEffect(() => {
    if (!pendingFocusKey || tab !== "grid") return;
    const frame = requestAnimationFrame(() => {
      const target = rightPane.current?.querySelector<HTMLElement>(`[data-cell-key="${pendingFocusKey}"]`)
        ?? leftPane.current?.querySelector<HTMLElement>(`[data-cell-key="${pendingFocusKey}"]`);
      if (target) target.focus({ preventScroll: true });
      setPendingFocusKey(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [pendingFocusKey, tab, safeStart]);

  // Initial jump to first change when switching to grid tab or loading a new run
  useEffect(() => {
    if (tab !== "grid" || gridChanges.length === 0) return;
    setChangeCursor(0);
    const first = gridChanges[0];
    scrollGridToCell(first.rowIndex, first.colIndex, first.rowId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run, tab, markedOnly, changedColsOnly]);

  const jumpNextChange = () => {
    if (!gridChanges.length) return;
    const next = (changeCursor + 1) % gridChanges.length;
    setChangeCursor(next);
    const target = gridChanges[next];
    scrollGridToCell(target.rowIndex, target.colIndex, target.rowId);
  };

  const jumpPrevChange = () => {
    if (!gridChanges.length) return;
    const prev = (changeCursor - 1 + gridChanges.length) % gridChanges.length;
    setChangeCursor(prev);
    const target = gridChanges[prev];
    scrollGridToCell(target.rowIndex, target.colIndex, target.rowId);
  };

  useEffect(() => {
    if (tab !== "grid") return;
    const onKey = (event: KeyboardEvent) => {
      if ((event.key !== "n" && event.key !== "p") || event.metaKey || event.ctrlKey || event.altKey) return;
      const tag = (event.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
      event.preventDefault();
      if (event.key === "n") jumpNextChange();
      else jumpPrevChange();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, gridChanges, changeCursor]);

  useEffect(() => {
    if (tab !== "feed") return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
      const tag = (event.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
      event.preventDefault();
      searchInput.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tab]);

  const scrollGrid = (event: UIEvent<HTMLDivElement>, side: number) => {
    const top = event.currentTarget.scrollTop;
    const left = event.currentTarget.scrollLeft;
    const other = side ? leftPane.current : rightPane.current;
    if (other) {
      if (other.scrollTop !== top) other.scrollTop = top;
      if (other.scrollLeft !== left) other.scrollLeft = left;
    }
    setStart(Math.max(0, Math.floor(top / rowHeight) - 2));
  };

  const scrollFeed = (event: UIEvent<HTMLDivElement>) => {
    setFeedStart(Math.max(0, Math.floor(event.currentTarget.scrollTop / feedRowHeight) - 2));
  };

  const jumpMinimapBucket = (bucketIndex: number) => {
    if (!filteredFeed.length || !feedPane.current) return;
    const targetRowMin = Math.floor((bucketIndex / 48) * shown.length);
    const foundIdx = filteredFeed.findIndex((item) => item.rowIndex >= targetRowMin);
    const idx = foundIdx === -1 ? filteredFeed.length - 1 : foundIdx;
    feedPane.current.scrollTop = idx * feedRowHeight;
    setFeedStart(Math.max(0, idx - 2));
  };

  const inspectInGrid = (rowId: number, colIndex: number) => {
    setTab("grid");
    const rowIndex = shown.indexOf(rowId);
    if (rowIndex >= 0) {
      const idx = gridChanges.findIndex((c) => c.rowId === rowId && c.colIndex === colIndex);
      if (idx >= 0) setChangeCursor(idx);
      requestAnimationFrame(() => scrollGridToCell(rowIndex, colIndex, rowId));
    }
  };

  return <section className="diff panel" aria-labelledby="diff-title">
    <div className="panel-title">
      <div>
        <h2 id="diff-title">Cell diff</h2>
        <p>{tab === "feed"
          ? `${filteredFeed.length.toLocaleString("en")} cell-level changes across ${markedRows.size.toLocaleString("en")} rows. Select any change to inspect it in the grid.`
          : "Corrupted input and cleaned output share row IDs. Next change scrolls both axes and focuses the cell."}</p>
      </div>
      <div className="diff-tabs" role="tablist" aria-label="Diff view mode">
        <button type="button" role="tab" aria-selected={tab === "feed"} className={`tab-btn${tab === "feed" ? " active" : ""}`} onClick={() => setTab("feed")}>
          Changes feed ({allChanges.length.toLocaleString("en")})
        </button>
        <button type="button" role="tab" aria-selected={tab === "grid"} className={`tab-btn${tab === "grid" ? " active" : ""}`} onClick={() => setTab("grid")}>
          Two-pane grid
        </button>
      </div>
    </div>

    <div className="legend">
      <span className="cell-injected">◇ Injected</span>
      {Object.entries(names).map(([key, label]) => <span key={key} className={`cell-${key}`}>{marks[key as Status]} {label}</span>)}
    </div>

    {tab === "feed" ? (
      <div className="feed-wrap" role="tabpanel" aria-label="Changes feed">
        <div className="filter-bar">
          <div className="chip-group" role="group" aria-label="Filter by status">
            {(["all", "fixed", "missed", "damaged", "injected"] as const).map((st) => (
              <button key={st} type="button" className={`chip${statusFilter === st ? " active" : ""}`}
                onClick={() => { setStatusFilter(st); setFeedStart(0); if (feedPane.current) feedPane.current.scrollTop = 0; }}>
                {st === "all" ? `All (${statusCounts.all})` : `${statusLabel(st)} (${statusCounts[st]})`}
              </button>
            ))}
          </div>
          <div className="chip-group" role="group" aria-label="Filter by change type">
            {kindOptions.map((kind) => (
              <button key={kind} type="button" className={`chip${kindFilter === kind ? " active" : ""}`}
                onClick={() => { setKindFilter(kind); setFeedStart(0); if (feedPane.current) feedPane.current.scrollTop = 0; }}>
                {kind === "all" ? "All types" : kind}
              </button>
            ))}
          </div>
          <input ref={searchInput} type="search" className="feed-search" aria-label="Search changes by row, column, or value"
            placeholder="Search row, column, or value… (/)" value={searchQuery}
            onKeyDown={(event) => { if (event.key === "Escape") { setSearchQuery(""); event.currentTarget.blur(); } }}
            onChange={(event) => { setSearchQuery(event.target.value); setFeedStart(0); if (feedPane.current) feedPane.current.scrollTop = 0; }} />
          {(statusFilter !== "all" || kindFilter !== "all" || searchQuery.trim() !== "") && (
            <button type="button" className="chip" onClick={() => {
              setStatusFilter("all");
              setKindFilter("all");
              setSearchQuery("");
              setFeedStart(0);
              if (feedPane.current) feedPane.current.scrollTop = 0;
            }}>Reset filters</button>
          )}
        </div>

        <div className="minimap-wrap" aria-label="Change density minimap">
          <span className="minimap-label">Row density</span>
          <div className="minimap" role="group" aria-label="Jump to row region">
            {minimap.map((bucket) => (
              <button key={bucket.idx} type="button"
                className={`minimap-bar${bucket.hasDamage ? " has-damage" : ""}${bucket.count === 0 ? " empty" : ""}`}
                style={{ opacity: bucket.count === 0 ? 0.16 : 0.35 + bucket.ratio * 0.65 }}
                title={`${bucket.count} changes in region ${bucket.idx + 1}/48`}
                aria-label={`Jump to region ${bucket.idx + 1} with ${bucket.count} changes`}
                onClick={() => jumpMinimapBucket(bucket.idx)} />
            ))}
          </div>
        </div>

        {filteredFeed.length === 0 ? (
          <p className="table-count">No changes match the active filters.</p>
        ) : (
          <div ref={feedPane} className="feed-scroll" tabIndex={0} role="region" aria-label="Virtualized changes feed" onScroll={scrollFeed}>
            <div className="feed-body" style={{ height: filteredFeed.length * feedRowHeight }}>
              {filteredFeed.slice(safeFeedStart, safeFeedStart + 14).map((item, offset) => (
                <div key={item.key} className="feed-row" style={{ top: (safeFeedStart + offset) * feedRowHeight, height: feedRowHeight }}>
                  <span className={`feed-status cell-${item.status}`}>{statusLabel(item.status)}</span>
                  <span className="feed-loc"><strong>#{item.rowId}</strong> · <code>{item.column}</code></span>
                  <span className="feed-diff" title={`${item.before} → ${item.after}`}>
                    <span className="val-before">{item.before}</span>
                    <span aria-hidden="true" className="val-arrow">→</span>
                    <span className="val-after">{item.after}</span>
                  </span>
                  <span className="feed-kind">{item.kindTag}</span>
                  <button type="button" className="feed-jump" onClick={() => inspectInGrid(item.rowId, item.colIndex)}>Grid →</button>
                </div>
              ))}
            </div>
          </div>
        )}
        <p className="table-count">{filteredFeed.length.toLocaleString("en")} changes shown · Click any row's Grid button to inspect in context</p>
      </div>
    ) : (
      <div role="tabpanel" aria-label="Two-pane grid">
        <div className="diff-toolbar">
          <button type="button" className="button secondary" disabled={!gridChanges.length} onClick={jumpPrevChange} title="Jump to previous changed cell (shortcut: P)">
            ← Prev
          </button>
          <button type="button" className="button secondary" disabled={!gridChanges.length} onClick={jumpNextChange} title="Jump to next changed cell (shortcut: N)">
            Next change ({gridChanges.length ? `${(changeCursor % gridChanges.length) + 1}/${gridChanges.length}` : "0"})
          </button>
          <label className="toggle">
            <input type="checkbox" checked={markedOnly}
              onChange={(event) => { setMarkedOnly(event.target.checked); setStart(0); setChangeCursor(0); setFilterRevision((c) => c + 1); }} />
            Changes only
          </label>
          <label className="toggle">
            <input type="checkbox" checked={changedColsOnly}
              onChange={(event) => { setChangedColsOnly(event.target.checked); setChangeCursor(0); setFilterRevision((c) => c + 1); }} />
            Changed columns only ({changedCols.length}/{run.columns.length})
          </label>
        </div>

        <div className="diff-panes">
          {[original, repaired].map((table, side) => {
            const title = side ? "Cleaned output" : "Corrupted input";
            return <div className="diff-pane" key={side}>
              <h3>{title}</h3>
              <div key={filterRevision} ref={side ? rightPane : leftPane} className="table-scroll" tabIndex={0} role="region" aria-label={`Scrollable ${title.toLowerCase()}`} onScroll={(event) => scrollGrid(event, side)}>
                <div className="virtual-table" role="table" aria-label={title} aria-rowcount={shown.length + 1} aria-colcount={visibleColIndices.length + 1}>
                  <div className="virtual-header virtual-line" role="row" style={trackStyle}>
                    <span role="columnheader" className="row-key">ID</span>
                    {visibleColIndices.map((ci) => <span role="columnheader" key={run.columns[ci]}>{run.columns[ci]}</span>)}
                  </div>
                  <div role="rowgroup" className="virtual-body" style={{ height: shown.length * rowHeight }}>
                    {shown.slice(safeStart, safeStart + 16).map((id, offset) => <div role="row" aria-rowindex={safeStart + offset + 2}
                      key={id} className="virtual-line virtual-row" style={{ ...trackStyle, top: (safeStart + offset) * rowHeight, height: rowHeight }}>
                      <span role="rowheader" className="row-key" title={duplicates.has(id) ? "Injected duplicate row" : `Row ${id}`}>{duplicates.has(id) && "◇ "}{id}</span>
                      {visibleColIndices.map((col) => {
                        const column = run.columns[col];
                        const row = table.get(id);
                        const state = cellState(side as 0 | 1, id, col, status, injected, duplicates);
                        const text = row ? renderCell(row[col]) : "Removed";
                        const tag = state === "injected" ? "◇ Injected" : state ? `${marks[state]} ${names[state]}` : "";
                        const cellKey = keyOf(id, col);
                        const isActive = activeKey === cellKey;
                        const tooltip = tag ? `${column} · ${tag}: ${text}` : `${column}: ${text}`;
                        return <span role="cell" key={column}
                          data-cell-key={cellKey}
                          tabIndex={state || isActive ? 0 : -1}
                          className={`diff-cell${state ? ` cell-${state}` : ""}${isActive ? " active-cell" : ""}`}
                          title={tooltip}
                          data-tip={tooltip}>
                          {tag && <small>{tag}</small>}
                          <span className="cell-val">{text}</span>
                        </span>;
                      })}
                    </div>)}
                  </div>
                </div>
              </div>
            </div>;
          })}
        </div>
        <p className="table-count" role="status" aria-live="polite">
          {shown.length.toLocaleString("en")} rows · {visibleColIndices.length} of {run.columns.length} columns in view
          {activeKey && ` · Focused cell ${activeKey}`}
        </p>
      </div>
    )}
  </section>;
}
