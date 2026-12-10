import { SpotlightCard } from "./bits";
import type { EvalSummary } from "./model";

const toc = [
  ["m-data", "Data & corruption"],
  ["m-formulas", "Typeset formulas"],
  ["m-baselines", "Baselines & limits"],
  ["m-timeline", "Integrity timeline"],
  ["m-prompt", "Prompt v2 template"],
  ["m-runtime", "Runtime and sources"],
] as const;

function Formula({ label, lhs, num, den, note }: { label: string; lhs: string; num: string; den?: string; note?: string }) {
  return (
    <div className="formula-card" role="group" aria-label={label}>
      <span className="formula-label">{label}</span>
      <div className="formula-expr">
        <span className="formula-lhs">{lhs} =</span>
        {den ? (
          <span className="formula-frac">
            <span className="frac-num">{num}</span>
            <span className="frac-den">{den}</span>
          </span>
        ) : (
          <span className="formula-inline">{num}</span>
        )}
      </div>
      {note && <small className="formula-note">{note}</small>}
    </div>
  );
}

export function Methodology({ evalSummary }: { evalSummary?: EvalSummary }) {
  const shortSha = evalSummary?.seedsSha256 ? `${evalSummary.seedsSha256.slice(0, 8)}…${evalSummary.seedsSha256.slice(-7)}` : "188c823a…42c7910";
  const toggleAll = (open: boolean) => {
    document.querySelectorAll<HTMLDetailsElement>(".method-section details").forEach((el) => { el.open = open; });
  };
  return <>
    <div className="page-heading">
      <span className="page-eyebrow">Benchmark Specification</span>
      <h1 className="blur-reveal">Methodology</h1>
      <p className="blur-reveal-delay">How Data Chaos Lab defines an error, scores Cell Repair F1, and protects held-out evaluation integrity.</p>
    </div>

    <div className="method-layout">
      <aside className="method-toc panel" aria-label="Methodology table of contents">
        <span className="toc-title">On this page</span>
        <ol>
          {toc.map(([id, label]) => (
            <li key={id}>
              <a href={`#methodology`} onClick={(event) => {
                event.preventDefault();
                document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
              }}>{label}</a>
            </li>
          ))}
        </ol>
        <div className="toc-actions">
          <button type="button" className="chip" onClick={() => toggleAll(true)}>Expand all</button>
          <button type="button" className="chip" onClick={() => toggleAll(false)}>Collapse all</button>
        </div>
      </aside>

      <div className="method-sections">
        <SpotlightCard as="section" className="panel method-section" id="m-data">
          <details open>
            <summary><h2>Data and corruption</h2></summary>
            <div className="method-body">
              <p>Orders, sensors, and catalog entries are original synthetic data. A seed, dataset, and recipe determine the dirty data. The mutation ledger stores each edit and injected row in order and is reversible.</p>
              <p>Recovery counts net altered truth cells once. A cell may have multiple contributing corruption types; per-type recovery can therefore overlap. Per-type damage counts collateral changes on rows affected by that corruption, so a damaged cell may appear in several type totals.</p>
            </div>
          </details>
        </SpotlightCard>

        <SpotlightCard as="section" className="panel method-section" id="m-formulas">
          <details open>
            <summary><h2>Typeset scoring formulas</h2></summary>
            <div className="method-body">
              <p>Every score compares the cleaned table cell-by-cell against the clean reference table. Floats use tolerance; dates and explicit units use canonical forms.</p>
              <div className="formula-grid">
                <Formula label="Recall (Recovery rate)" lhs="R" num="Restored cells" den="Net corrupted truth cells" note="Fraction of injected defects fixed." />
                <Formula label="Precision" lhs="P" num="Restored cells" den="All changed truth cells + added cells" note="Penalizes unnecessary or harmful edits." />
                <Formula label="Cell Repair F1" lhs="F1" num="2 × P × R" den="P + R" note="Harmonic mean of Precision and Recall (1.0 when input has 0 errors and stays untouched)." />
                <Formula label="Collateral Damage" lhs="D" num="Damaged originally-correct cells + added cells" den="Originally correct truth cells" note="Deleting a good row can damage all of its cells." />
                <Formula label="Net Score" lhs="Net" num="100 × (R − D)" note="Balances recovery against collateral damage." />
              </div>
              <p>Duplicate removal is tracked separately with duplicate precision and duplicate recall. Idempotency checks whether <code>clean(clean(df)).equals(clean(df))</code>.</p>
            </div>
          </details>
        </SpotlightCard>

        <SpotlightCard as="section" className="panel method-section" id="m-baselines">
          <details open>
            <summary><h2>Baselines and limits</h2></summary>
            <div className="method-body">
              <p>The no-op returns its input. The oracle reverses the ledger. The rule-based baseline was hand-written by the benchmark author with knowledge of the corruption types it must undo (for example the exact junk characters and mojibake patterns), so it is closer to an upper bound for hand-written rules. The LLM prompts deliberately contain no such hints, so this is not a like-for-like comparison.</p>
              <p>A separate schema-only <strong>Generic baseline</strong> (written only from column types, ranges, enums, and canonical formats without knowledge of corruption recipes; added after the main evaluation and not tuned on any seed) is evaluated on the same fresh seeds <code>2001–2020</code>. Known limitation: <code>generic_baseline</code> is idempotent in only 30 of 180 cases (left unchanged for v1; scheduled for v1.1 fix and re-evaluation on new frozen seeds <code>3001–3020</code>). Synthetic defects and fixed conversion rules simplify real data.</p>
              <p><strong>Final v1 evaluation. LLM coverage is partial.</strong> Recordings use free-tier models, one generation per cell, and are frozen for v1. No like-for-like comparison between prompt v1 and v2 is possible because models and datasets differ.</p>
            </div>
          </details>
        </SpotlightCard>

        <SpotlightCard as="section" className="panel method-section" id="m-timeline">
          <details open>
            <summary><h2>Evaluation integrity timeline</h2></summary>
            <div className="method-body">
              <ol className="timeline">
                <li>
                  <span className="tl-tag">Stage 1 · Dev seeds</span>
                  <strong>Seeds <code>23</code> and <code>77</code> (18 dev cases)</strong>
                  <p>Used for engine development, replay inspection, and authoring Prompt v2 after observing Prompt v1 failures — never using held-out seeds or the answer key.</p>
                </li>
                <li>
                  <span className="tl-tag">Stage 2 · Interim held-out (archived)</span>
                  <strong>Seeds <code>1001–1020</code> (archived in <code>evals/results/interim.md</code>)</strong>
                  <p>Surfaced deprecated pandas 1.x syntax, destructive nulling, and a non-idempotency bug in the rule-based baseline (88/180 idempotent because deduplication ran before numeric imputation). Archived as <em>already seen</em> once inspected.</p>
                </li>
                <li className="tl-active">
                  <span className="tl-tag">Stage 3 · Frozen v1 release</span>
                  <strong>Fresh seeds <code>2001–2020</code> · commit <code>a259bde</code> · SHA-256 <code>{shortSha}</code></strong>
                  <p>Frozen prior to running the fixed rule-based baseline (180/180 idempotent), untuned <code>generic_baseline</code>, and frozen free-tier LLM recordings in Pyodide 0.29.4 inside headless Chrome ({evalSummary ? `${evalSummary.totalTrials.toLocaleString("en")} sandbox trials across ${evalSummary.uniqueCasesTotal} unique cases` : "180 unique cases"}).</p>
                </li>
                <li>
                  <span className="tl-tag">Stage 4 · Planned v1.1 (not run)</span>
                  <strong>New fresh seeds <code>3001–3020</code> (frozen beforehand)</strong>
                  <p>Fix <code>generic_baseline</code> idempotency (30/180), test Prompt v3 (invalid-date handling without <code>try/except</code>), and investigate whether <code>gemini-3.6-flash</code> timeouts reflect a thinking model needing a longer timeout (unconfirmed hypothesis).</p>
                </li>
              </ol>
            </div>
          </details>
        </SpotlightCard>

        <SpotlightCard as="section" className="panel method-section" id="m-prompt">
          <details>
            <summary><h2>Prompt v2 (<code>pandas-clean-v2</code>)</h2></summary>
            <div className="method-body">
              <p>Authored after observing Prompt v1 failures on dev seeds <code>23</code> and <code>77</code>. Specifies the Python 3.13.2 / pandas 2.3.3 / NumPy 2.2.5 runtime, AST sandbox rules, a generic pandas 2.x cheat sheet, the data dictionary, and an 18-row corrupted dev sample — with no benchmark-specific corruption hints, no ledger, and no truth.</p>
              <pre><code>{`Write one plain Python function \`def clean(df):\` that returns a cleaned pandas DataFrame.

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
- Make \`clean(df)\` strictly idempotent: \`clean(clean(df)).equals(clean(df))\`.`}</code></pre>
            </div>
          </details>
        </SpotlightCard>

        <SpotlightCard as="section" className="panel method-section" id="m-runtime">
          <details open>
            <summary><h2>Runtime and sources</h2></summary>
            <div className="method-body">
              <p>Pyodide 0.29.4 runs Python 3.13.2 with pandas 2.3.3 and NumPy 2.2.5. The frontend uses Vite 8.4.0 and React 19.2.0. The same Python benchmark powers shipped examples and live runs.</p>
              <p><a href="/notices/SOURCES.txt">Runtime source information</a> · <a href="/notices/Pyodide-LICENSE.txt">Pyodide license notices</a> · <a href="#methodology" onClick={(event) => { event.preventDefault(); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Back to top ↑</a></p>
            </div>
          </details>
        </SpotlightCard>
      </div>
    </div>
  </>;
}
