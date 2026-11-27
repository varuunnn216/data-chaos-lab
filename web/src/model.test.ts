import { describe, expect, it } from "vitest";
import { initial, labels, readRoute, replayKey, route, summarize } from "./model";
import type { Config, Kind, Summary } from "./model";

describe("share routes", () => {
  it("round-trips shipped replays", () => {
    const config: Config = { dataset: "sensors", seed: 23, level: "brutal", agent: "oracle" };
    expect(readRoute(route("lab", config))).toEqual({ page: "lab", config });
    expect(replayKey(config)).toBe("sensors-23-brutal-oracle");
  });
  it("round-trips custom intensity", () => {
    const intensity = Object.fromEntries(Object.keys(labels).map((key, index) => [key, index])) as Record<Kind, number>;
    const config: Config = { ...initial, level: "custom", intensity };
    expect(readRoute(route("break", config))).toEqual({ page: "break", config });
  });
  it("rejects invalid and special values", () => {
    expect(readRoute("#lab?dataset=__proto__&seed=-1&level=custom&agent=toString").config).toEqual(initial);
    expect(readRoute("#unknown").page).toBe("home");
  });
});

describe("leaderboard aggregation", () => {
  it("computes mean and bounds separately for each agent", () => {
    const fixture = (f1: number) => ({
      config: initial, scores: { repair_f1: f1, recovery_rate: 0.5, damage_rate: 0, net_score: 50 },
    } as Summary);
    const [baseline, ...others] = summarize([fixture(.2), fixture(.8)]);
    expect(baseline.f1).toEqual({ mean: .5, min: .2, max: .8 });
    expect(others.every((agent) => agent.f1 === null)).toBe(true);
  });
});
