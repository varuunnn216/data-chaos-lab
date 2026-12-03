import { useEffect, useRef, useState } from "react";
import { prepareLiveAssets } from "./liveAssets";
import type { Config, Run, Summary } from "./model";

export type LiveStage = "download" | "boot" | "corrupt" | "clean" | "score";
export type Phase =
  | { kind: "idle" }
  | { kind: "loading"; stage: "download" | "boot"; loaded: number; total: number }
  | { kind: "running"; stage: "corrupt" | "clean" | "score"; index: number; count: number }
  | { kind: "error"; message: string };

type Message =
  | { type: "stage"; stage: "boot" }
  | { type: "running"; index: number; count: number; stage: "corrupt" | "clean" | "score" }
  | { type: "progress"; index: number; count: number; result: Run | Summary }
  | { type: "done"; results: (Run | Summary)[] }
  | { type: "error"; message: string };

export function useLive() {
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const worker = useRef<Worker | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const active = useRef(false);
  const downloading = useRef<AbortController | null>(null);

  function clear() {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }
  function terminate() {
    clear();
    downloading.current?.abort();
    downloading.current = null;
    worker.current?.terminate();
    worker.current = null;
    active.current = false;
  }
  useEffect(() => terminate, []);
  function cancel() {
    terminate();
    setPhase({ kind: "idle" });
  }
  function fail(message: string) {
    terminate();
    setPhase({ kind: "error", message });
  }
  async function run(
    configs: Config[],
    detail: boolean,
    onDone: (results: (Run | Summary)[]) => void,
    fixture?: "timeout" | "copy",
    onStep?: (result: Run | Summary, index: number, count: number) => void,
  ) {
    if (active.current) return;
    if (typeof Worker === "undefined" || typeof WebAssembly === "undefined") {
      setPhase({ kind: "error", message: "Live execution is unavailable in this browser (Web Workers or WebAssembly missing). Static replays and the leaderboard remain fully available." });
      return;
    }
    active.current = true;
    let controller: AbortController | null = null;
    try {
      setPhase({ kind: "loading", stage: "download", loaded: 0, total: 0 });
      timer.current = setTimeout(() => fail("Runtime startup stalled. Cancel or try Run live again."), 120_000);
      let assets;
      if (!worker.current) {
        controller = new AbortController();
        downloading.current = controller;
        assets = await prepareLiveAssets(controller.signal, (loaded, total) => setPhase({ kind: "loading", stage: "download", loaded, total }));
        if (controller.signal.aborted) return;
        downloading.current = null;
        setPhase({ kind: "loading", stage: "boot", loaded: 1, total: 1 });
      }
      const target = worker.current ??= new Worker(new URL("./live.worker.ts", import.meta.url), { type: "module" });
      target.onmessage = ({ data }: MessageEvent<Message>) => {
        if (data.type === "stage" && data.stage === "boot") {
          setPhase({ kind: "loading", stage: "boot", loaded: 1, total: 1 });
        }
        if (data.type === "running") {
          clear();
          setPhase({ kind: "running", stage: data.stage, index: data.index, count: data.count });
          timer.current = setTimeout(() => fail("The live run exceeded 10 seconds and was stopped."), 10_000);
        }
        if (data.type === "progress") {
          onStep?.(data.result, data.index, data.count);
        }
        if (data.type === "done") {
          clear();
          active.current = false;
          setPhase({ kind: "idle" });
          onDone(data.results);
        }
        if (data.type === "error") fail(data.message);
      };
      target.onerror = () => fail("The live worker stopped — likely due to low browser memory (~70 MiB WebAssembly heap required). Static replays remain available, or try a calmer setup.");
      target.postMessage({ configs, detail, fixture, assets }, assets?.files.map(([, data]) => data) ?? []);
    } catch (error) {
      if (controller?.signal.aborted) return;
      fail(error instanceof Error ? error.message : "Could not start the live worker.");
    }
  }
  return { phase, run, cancel, busy: phase.kind === "running" || phase.kind === "loading" };
}
