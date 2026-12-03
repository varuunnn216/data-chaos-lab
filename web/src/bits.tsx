import { useEffect, useState } from "react";
import type { MouseEvent as ReactMouseEvent, ReactNode } from "react";
import { tokenizeInlineCode } from "./model";

export function formatCountValue(value: number, mode: "percent" | "integer" | "decimal"): string {
  if (mode === "percent") return `${(value * 100).toFixed(1)}%`;
  if (mode === "integer") return Math.round(value).toLocaleString("en");
  return value.toFixed(1);
}

/**
 * Subtle eased numeric counter for KPI tiles.
 * Respects prefers-reduced-motion and snaps cleanly to the final value.
 */
export function CountUp({ value, mode }: { value: number; mode: "percent" | "integer" | "decimal" }) {
  const [display, setDisplay] = useState(value);

  useEffect(() => {
    const reduced = typeof window !== "undefined" && (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false);
    if (reduced || typeof requestAnimationFrame !== "function") {
      setDisplay(value);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const duration = 360;
    const from = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(from + (value - from) * eased);
      if (t < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);

  return <>{formatCountValue(display, mode)}</>;
}

/**
 * Renders backtick-delimited inline code safely without raw backticks.
 */
export function InlineCode({ text }: { text: string }) {
  const tokens = tokenizeInlineCode(text);
  return <>{tokens.map((tok, i) => tok.type === "code" ? <code key={i}>{tok.value}</code> : <span key={i}>{tok.value}</span>)}</>;
}

/**
 * Subtle cursor-tracking radial highlight for cards (CSS-only, respects reduced motion).
 */
export function handleSpotlightMove(event: ReactMouseEvent<HTMLElement>) {
  const rect = event.currentTarget.getBoundingClientRect();
  event.currentTarget.style.setProperty("--spot-x", `${event.clientX - rect.left}px`);
  event.currentTarget.style.setProperty("--spot-y", `${event.clientY - rect.top}px`);
}

export function SpotlightCard({
  as = "div",
  className = "",
  children,
  ...rest
}: {
  as?: "div" | "aside" | "section" | "article";
  className?: string;
  children: ReactNode;
  "aria-labelledby"?: string;
  id?: string;
}) {
  const Tag = as;
  return (
    <Tag className={`spotlight ${className}`.trim()} onMouseMove={handleSpotlightMove} {...rest}>
      {children}
    </Tag>
  );
}

/**
 * Lightweight static CSS grid backdrop (zero JS animation loop, high Lighthouse performance).
 */
export function ChaosGridBackground() {
  return <div className="bg-grid" aria-hidden="true" />;
}
