import { describe, expect, it } from "vitest";
import { GUARD_ORDER, guardChain, kitchenSteps, lpPullCheck, reduceRun, type GuardContext, type LiquidityHour, type Mandate, type StewardEvent } from "../src";

const events = (removedUsd: number, addedUsd: number, depthNowUsd: number, removeEvents = 1): LiquidityHour => ({ kind: "events", addedUsd, removedUsd, removeEvents, depthNowUsd });

describe("LP pull alarm", () => {
  it("passes at 14.9% removed and blocks at 15.1%", () => {
    // Depth an hour ago was 100: 14.9 removed leaves 85.1.
    const under = lpPullCheck(events(14.9, 0, 85.1));
    expect(under.status).toBe("pass");
    expect(under.removedPct).toBeCloseTo(14.9, 9);
    const over = lpPullCheck(events(15.1, 0, 84.9, 3));
    expect(over.status).toBe("block");
    expect(over.removedPct).toBeCloseTo(15.1, 9);
    expect(over.detail).toBe("LP pull: 15.1% of pool depth was removed in the last hour (3 remove events, net of adds, from Coingecko liquidity events), limit 15.0%");
  });

  it("counts only net removal, so a remove-then-add hour does not trip it", () => {
    // 30 pulled, then 20 put back: net 10 of a depth that was 100.
    const r = lpPullCheck(events(30, 20, 90, 2));
    expect(r.status).toBe("pass");
    expect(r.removedPct).toBeCloseTo(10, 9);
    // More added than removed is no removal at all.
    expect(lpPullCheck(events(5, 40, 135)).removedPct).toBe(0);
  });

  it("reports missing data as unavailable, never as a pass", () => {
    const r = lpPullCheck({ kind: "unavailable", reason: "Coingecko does not track liquidity events for this pool, and no earlier pool snapshot has been saved for this run yet" });
    expect(r).toMatchObject({ status: "unavailable", removedPct: null });
    expect(r.detail).toMatch(/^check unavailable: /);
    expect(lpPullCheck(events(0, 0, 0, 0)).status).toBe("unavailable");
  });

  it("uses reserve snapshots an hour apart as an estimate, net of the price move", () => {
    // Price fell to a quarter, so a constant-product reserve halves with no liquidity moved.
    const priceOnly = lpPullCheck({ kind: "snapshots", reserveBeforeUsd: 1000, priceBeforeUsd: 1, reserveNowUsd: 500, priceNowUsd: 0.25, minutesApart: 60 });
    expect(priceOnly.status).toBe("pass");
    expect(priceOnly.removedPct).toBeCloseTo(0, 9);
    expect(priceOnly.estimate).toBe(true);
    // Same price, reserve down 20%: liquidity left.
    const pulled = lpPullCheck({ kind: "snapshots", reserveBeforeUsd: 1000, priceBeforeUsd: 1, reserveNowUsd: 800, priceNowUsd: 1, minutesApart: 58 });
    expect(pulled.status).toBe("block");
    expect(pulled.detail).toContain("estimate from the Coingecko pool reserve 58 minutes apart");
    // A snapshot from three hours ago is not an hour apart.
    expect(lpPullCheck({ kind: "snapshots", reserveBeforeUsd: 1000, priceBeforeUsd: 1, reserveNowUsd: 800, priceNowUsd: 1, minutesApart: 180 }).status).toBe("unavailable");
  });
});

describe("LP pull alarm in the guard chain", () => {
  const mandate: Mandate = { tokenMint: "MINT", sellFraction: 1, deadlineHours: 3, maxImpactBps: 200, maxParticipationPct: 10, mode: "paper" };
  const ctx: GuardContext = {
    mandate,
    trancheIndex: 0,
    sizeTokens: 100,
    trancheUsd: 100,
    now: "2026-12-01T01:00:00.000Z",
    deadline: "2026-12-01T03:30:00.000Z",
    probePriceUsd: 1,
    marketPriceUsd: 1,
    freshImpactBps: 100,
    lastHourVolumeUsd: 5000,
    liquidity: events(2, 0, 98),
    holderAlarm: false,
    alarmAcknowledged: false,
    killSwitch: false,
    effectiveMaxImpactBps: 200,
    effectiveMaxParticipationPct: 10,
  };
  const run = guardChain();

  it("runs after the volume share check and before the holder alarm", () => {
    expect(GUARD_ORDER.indexOf("lpPull")).toBe(GUARD_ORDER.indexOf("participationCap") + 1);
    expect(run(ctx).trail.map((t) => t.guard)).toEqual([...GUARD_ORDER]);
  });

  it("blocks with the percentage and source as the reason", () => {
    const r = run({ ...ctx, liquidity: events(20, 0, 80, 4) });
    expect(r.result).toMatchObject({ pass: false, guard: "lpPull", action: "block" });
    expect((r.result as { reason: string }).reason).toContain("20.0% of pool depth was removed in the last hour");
  });

  it("shows the removed share when it passes", () => {
    expect(run(ctx).trail.find((t) => t.guard === "lpPull")).toEqual({ guard: "lpPull", pass: true, detail: "2.0% of pool depth removed in the last hour (1 remove event, net of adds, from Coingecko liquidity events)" });
  });

  it("marks a check it could not run, and lets the other guards decide", () => {
    for (const liquidity of [undefined, { kind: "unavailable", reason: "no data" } as const]) {
      const r = run({ ...ctx, liquidity });
      expect(r.result.pass).toBe(true);
      const t = r.trail.find((x) => x.guard === "lpPull")!;
      expect(t.unavailable).toBe(true);
      expect(t.detail).toMatch(/^check unavailable: /);
    }
    // Missing liquidity data does not hide a block from a later guard.
    expect(run({ ...ctx, liquidity: undefined, holderAlarm: true }).result).toMatchObject({ pass: false, guard: "holderAlarm" });
  });

  it("lights an amber lamp in the Kitchen view for an unavailable check", () => {
    const at = "2026-12-01T01:00:00.000Z";
    const ev = (type: string, payload: unknown, position: number): StewardEvent => ({ id: `e${position}`, run_id: "r", type: type as StewardEvent["type"], payload, created_at: at, position });
    const trail = run({ ...ctx, liquidity: undefined, holderAlarm: true }).trail;
    const steps = kitchenSteps([
      ev("mandate_confirmed", { mandate, wallet: "W" }, 0),
      ev("plan_created", { plan: { tranches: [{ index: 0, at, sizeTokens: 100, expectedImpactBps: 50, poolAddress: "P" }], deadline: ctx.deadline }, context: {} }, 1),
      ev("guard_blocked", { at, trancheIndex: 0, result: { pass: false, guard: "holderAlarm", reason: "paused", action: "pause" }, trail, skipped: false, retries: 1, sizeTokens: 100, values: [] }, 2),
    ]);
    const lamps = steps.find((s) => s.station === "guards")!.lamps!;
    expect(lamps.find((l) => l.guard === "lpPull")!.state).toBe("unavailable");
    expect(lamps.find((l) => l.guard === "holderAlarm")!.state).toBe("fail");
  });
});

describe("pool snapshots in the run state", () => {
  it("keeps the last pool snapshot from tick events", () => {
    const ev = (payload: unknown, position: number): StewardEvent => ({ id: `t${position}`, run_id: "r", type: "tick", payload, created_at: "x", position });
    const s = reduceRun("r", [
      ev({ at: "2026-12-01T01:00:00.000Z", idle: true, pool: { at: "2026-12-01T01:00:00.000Z", reserveUsd: 1000, priceUsd: 0.5 } }, 0),
      ev({ at: "2026-12-01T01:30:00.000Z", trancheIndex: 0 }, 1),
    ]);
    expect(s.lastPool).toEqual({ at: "2026-12-01T01:00:00.000Z", reserveUsd: 1000, priceUsd: 0.5 });
  });
});
