import { describe, expect, it } from "vitest";
import {
  ImpactCurve,
  applyProposal,
  backtest,
  checkGrounding,
  daysToExit,
  fillBenchmarkBps,
  guardChain,
  hashId,
  holderRace,
  nextDueTranche,
  planExit,
  realisableValue,
  reduceRun,
  renderGrounded,
  sourced,
  makeSource,
  validateMandate,
  volumeProfile,
  type Candle,
  type GuardContext,
  type Mandate,
  type Quote,
  type StewardEvent,
} from "../src";

const q = (inTokens: number, outUsd: number): Quote => ({
  inputMint: "M",
  outputMint: "USDC",
  inTokens,
  outUsd,
  jupiterImpactPct: null,
  router: "metis",
  feeBps: 0,
});

// Reference price $1. 100 tokens lose 1%, 1000 tokens lose 10%.
const curve = new ImpactCurve([q(0.001, 0.001), q(100, 99), q(1000, 900)]);

const MINT = "Dfh5DzRgSvvCFDoYc2ciTkMrbDfRKybA4SoFbPmApump";
const mandate: Mandate = {
  tokenMint: MINT,
  sellFraction: 1,
  deadlineHours: 3,
  maxImpactBps: 200,
  maxParticipationPct: 10,
  mode: "paper",
};

describe("ImpactCurve", () => {
  it("uses the probe as the reference price", () => {
    expect(curve.refPriceUsd).toBeCloseTo(1, 9);
  });
  it("interpolates impact between quoted sizes", () => {
    expect(curve.impactAt(100)).toBeCloseTo(100, 6);
    expect(curve.impactAt(550)).toBeCloseTo(550, 6);
    expect(curve.impactAt(50)).toBeCloseTo(50, 2);
  });
  it("extrapolates past the largest quote with the last slope", () => {
    expect(curve.impactAt(2000)).toBeCloseTo(2000, 6);
  });
  it("finds the largest size under an impact cap", () => {
    expect(curve.maxTokensForImpact(200)).toBeCloseTo(200, 6);
    expect(curve.maxTokensForImpact(5000)).toBe(1000);
  });
  it("computes expected proceeds", () => {
    expect(curve.proceedsUsd(100)).toBeCloseTo(99, 6);
  });
  it("never lets impact fall as size grows", () => {
    const noisy = new ImpactCurve([q(1, 1), q(10, 9.5), q(20, 19.5)]);
    expect(noisy.points[2].impactBps).toBeGreaterThanOrEqual(noisy.points[1].impactBps);
  });
});

describe("realisableValue", () => {
  it("uses the full-size quote", () => {
    expect(realisableValue([q(1, 1), q(1000, 900)], 1000).realisableUsd).toBe(900);
  });
  it("returns null without a full-size quote", () => {
    expect(realisableValue([q(1, 1)], 1000).realisableUsd).toBeNull();
  });
});

describe("daysToExit", () => {
  const flat = new Array(24).fill(10_000);
  it("is bound by impact when the impact cap is smaller", () => {
    // 10% of $10k = $1k per hour, impact cap $500 per hour, so $12k per day.
    const d = daysToExit(30_000, flat, 10, 500);
    expect(d.dailyCapacityUsd).toBe(12_000);
    expect(d.days).toBeCloseTo(2.5, 9);
    expect(d.binding).toBe("impact");
  });
  it("is bound by participation when volume is the limit", () => {
    const d = daysToExit(30_000, flat, 10, 5_000);
    expect(d.dailyCapacityUsd).toBe(24_000);
    expect(d.days).toBeCloseTo(1.25, 9);
    expect(d.binding).toBe("participation");
  });
  it("is infinite with no volume", () => {
    expect(daysToExit(1000, new Array(24).fill(0), 10, 500).days).toBe(Infinity);
  });
});

describe("volumeProfile", () => {
  it("averages volume per UTC hour", () => {
    const d1 = Date.UTC(2026, 11, 1) / 1000;
    const d2 = Date.UTC(2026, 11, 2) / 1000;
    const c = (t: number, v: number): Candle => [t, 1, 1, 1, 1, v];
    const p = volumeProfile([c(d1, 100), c(d1 + 3600, 300), c(d2, 200), c(d2 + 3600, 500)]);
    expect(p.hourlyUsd[0]).toBe(150);
    expect(p.hourlyUsd[1]).toBe(400);
    expect(p.dailyUsd).toBe(550);
    expect(p.busiestHours.slice(0, 2)).toEqual([1, 0]);
  });
});

describe("holderRace", () => {
  it("rebuilds the share from net trades and skips LP accounts", () => {
    const r = holderRace(
      [
        { address: "A", label: null, amount: 300, percentage: 30 },
        { address: "LP1", label: "LP", amount: 200, percentage: 20 },
        { address: "B", label: null, amount: 100, percentage: 10 },
      ],
      { A: -100 },
    )!;
    expect(r.shareNowPct).toBeCloseTo(40, 9);
    expect(r.shareThenPct).toBeCloseTo(50, 9);
    expect(r.deltaPp).toBeCloseTo(-10, 9);
    expect(r.sellers).toBe(1);
    expect(r.considered).toBe(2);
    expect(r.flagged).toBe(true);
  });
  it("does not flag small moves", () => {
    const r = holderRace([{ address: "A", label: null, amount: 300, percentage: 30 }], { A: -10 })!;
    expect(r.deltaPp).toBeCloseTo(-1, 9);
    expect(r.flagged).toBe(false);
  });
});

describe("planExit", () => {
  const hourly = new Array(24).fill(0);
  hourly[1] = 1000;
  hourly[2] = 5000;
  hourly[3] = 2000;
  const profile = volumeProfile([]);
  profile.hourlyUsd = hourly;
  const base = { mandate, priceUsd: 1, impact: curve, profile, now: "2026-12-01T00:30:00.000Z", poolAddress: "POOL" };

  it("fills the busiest hours first, each under both caps, in time order", () => {
    const plan = planExit({ ...base, positionTokens: 500 });
    expect(plan.slotsConsidered).toBe(3);
    expect(plan.tranches.map((t) => [t.at.slice(11, 16), Math.round(t.sizeTokens)])).toEqual([
      ["01:00", 100],
      ["02:00", 200],
      ["03:00", 200],
    ]);
    expect(plan.tranches[1].expectedImpactBps).toBeCloseTo(200, 6);
    expect(plan.shortfallTokens).toBe(0);
  });
  it("reports a shortfall when the deadline is too tight", () => {
    const plan = planExit({ ...base, positionTokens: 800 });
    expect(plan.plannedTokens).toBeCloseTo(500, 6);
    expect(plan.shortfallTokens).toBeCloseTo(300, 6);
  });
  it("respects sellFraction", () => {
    const plan = planExit({ ...base, mandate: { ...mandate, sellFraction: 0.5 }, positionTokens: 400 });
    expect(plan.targetTokens).toBe(200);
    expect(plan.plannedTokens).toBeCloseTo(200, 6);
  });
});

describe("guard chain", () => {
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
    holderAlarm: false,
    alarmAcknowledged: false,
    killSwitch: false,
    effectiveMaxImpactBps: 200,
    effectiveMaxParticipationPct: 10,
  };
  const run = guardChain();
  it("passes a clean tranche", () => {
    expect(run(ctx).result.pass).toBe(true);
  });
  it("blocks on a wide price gap", () => {
    const r = run({ ...ctx, probePriceUsd: 1.03 });
    expect(r.result).toMatchObject({ pass: false, guard: "priceGap" });
  });
  it("blocks over the impact cap", () => {
    expect(run({ ...ctx, freshImpactBps: 250 }).result).toMatchObject({ pass: false, guard: "impactCap" });
  });
  it("blocks over the participation cap", () => {
    // 10% of $500 is $50, tranche is $100
    expect(run({ ...ctx, lastHourVolumeUsd: 500 }).result).toMatchObject({ pass: false, guard: "participationCap" });
  });
  it("pauses on a holder alarm until acknowledged", () => {
    expect(run({ ...ctx, holderAlarm: true }).result).toMatchObject({ pass: false, guard: "holderAlarm", action: "pause" });
    expect(run({ ...ctx, holderAlarm: true, alarmAcknowledged: true }).result.pass).toBe(true);
  });
  it("checks the kill switch before anything else", () => {
    const r = run({ ...ctx, killSwitch: true, probePriceUsd: 2 });
    expect(r.result).toMatchObject({ pass: false, guard: "killSwitch" });
    expect(r.trail).toHaveLength(1);
  });
  it("blocks under the price floor", () => {
    expect(run({ ...ctx, mandate: { ...mandate, minPriceUsd: 1.5 } }).result).toMatchObject({ guard: "minPrice" });
  });
  it("blocks once the deadline has passed", () => {
    const r = run({ ...ctx, now: "2026-12-01T04:00:00.000Z" });
    expect(r.result).toMatchObject({ pass: false, guard: "deadline" });
    expect((r.result as { reason: string }).reason).toContain("has passed");
  });
  it("gives every guard a plain reason when it stops a tranche, and records the trail up to it", () => {
    const cases: Array<[string, Partial<typeof ctx>]> = [
      ["killSwitch", { killSwitch: true }],
      ["deadline", { now: "2026-12-01T04:00:00.000Z" }],
      ["priceGap", { probePriceUsd: 1.03 }],
      ["minPrice", { mandate: { ...mandate, minPriceUsd: 1.5 } }],
      ["impactCap", { freshImpactBps: 250 }],
      ["participationCap", { lastHourVolumeUsd: 500 }],
      ["holderAlarm", { holderAlarm: true }],
    ];
    for (const [guard, patch] of cases) {
      const r = run({ ...ctx, ...patch });
      expect(r.result).toMatchObject({ pass: false, guard });
      const reason = (r.result as { reason: string }).reason;
      expect(reason.length).toBeGreaterThan(10);
      expect(reason).not.toMatch(/undefined|NaN|null/);
      expect(r.trail.at(-1)).toMatchObject({ guard, pass: false });
    }
  });
});

describe("fill benchmark", () => {
  it("scores a fill against the volume-weighted price", () => {
    const trades = [
      { ts: 0, kind: "buy" as const, tokenPriceUsd: 1, tokenAmount: 100, volumeUsd: 100, trader: "x" },
      { ts: 0, kind: "sell" as const, tokenPriceUsd: 2, tokenAmount: 50, volumeUsd: 100, trader: "y" },
    ];
    const b = fillBenchmarkBps({ tokensSold: 10, usdReceived: 13 }, trades)!;
    expect(b.vwapUsd).toBeCloseTo(4 / 3, 9);
    expect(b.bps).toBeCloseTo(-250, 6);
  });
  it("returns null with no trades", () => {
    expect(fillBenchmarkBps({ tokensSold: 1, usdReceived: 1 }, [])).toBeNull();
  });
});

describe("supervisor tighten-only rule", () => {
  it("ignores looser limits and clips speed_up", () => {
    const a = applyProposal(
      { action: "speed_up", reason: "", citedValueIds: [], limits: { maxImpactBps: 500 } },
      { mandate, plannedTokens: 100, remainingTokens: 120, maxTokensForImpact: (c) => curve.maxTokensForImpact(c) },
    );
    expect(a.effectiveMaxImpactBps).toBe(200);
    expect(a.sizeTokens).toBe(120);
    expect(a.notes).toContain("ignored a request to loosen the impact limit");
  });
  it("accepts tighter limits and shrinks the size", () => {
    const a = applyProposal(
      { action: "continue", reason: "", citedValueIds: [], limits: { maxImpactBps: 50 } },
      { mandate, plannedTokens: 100, remainingTokens: 1000, maxTokensForImpact: (c) => curve.maxTokensForImpact(c) },
    );
    expect(a.effectiveMaxImpactBps).toBe(50);
    expect(a.sizeTokens).toBeCloseTo(50, 3);
  });
  it("halves on slow and zeroes on pause", () => {
    const ctx = { mandate, plannedTokens: 100, remainingTokens: 1000, maxTokensForImpact: () => 1e9 };
    expect(applyProposal({ action: "slow", reason: "", citedValueIds: [] }, ctx).sizeTokens).toBe(50);
    expect(applyProposal({ action: "pause", reason: "", citedValueIds: [] }, ctx).sizeTokens).toBe(0);
  });
});

describe("grounding", () => {
  const src = makeSource("coingecko", "/x", {}, "2026-12-01T00:00:00Z");
  const v = sourced(5000, src, "a", { unit: "usd" });
  const known = new Set([v.id]);
  it("accepts placeholders and renders them", () => {
    const t = `Marked at {{v:${v.id}}} today.`;
    expect(checkGrounding(t, known)).toEqual({ ok: true });
    expect(renderGrounded(t, new Map([[v.id, v]]))).toBe("Marked at $5,000.00 today.");
  });
  it("rejects typed digits", () => {
    const r = checkGrounding("Worth about 5000 dollars.", known);
    expect(r.ok).toBe(false);
  });
  it("rejects unknown ids", () => {
    expect(checkGrounding("{{v:deadbeef00}}", known).ok).toBe(false);
  });
  it("allows listed token symbols with digits", () => {
    expect(checkGrounding("Sell GME2 slowly.", known, ["GME2"])).toEqual({ ok: true });
  });
});

describe("mandate specs", () => {
  it("accepts a valid mandate and names failures", () => {
    expect(validateMandate(mandate).ok).toBe(true);
    const bad = validateMandate({ ...mandate, sellFraction: 2, maxImpactBps: 1 });
    expect(bad.failures).toHaveLength(2);
  });
});

describe("hashId", () => {
  it("is stable and 10 hex chars", () => {
    expect(hashId("abc")).toBe(hashId("abc"));
    expect(hashId("abc")).toMatch(/^[0-9a-f]{10}$/);
    expect(hashId("abc")).not.toBe(hashId("abd"));
  });
});

describe("run state from events", () => {
  const ev = (type: StewardEvent["type"], payload: unknown, i: number): StewardEvent => ({
    id: String(i),
    run_id: "r",
    type,
    payload,
    created_at: `2026-12-01T00:00:0${i}.000Z`,
  });
  const plan = {
    tranches: [
      { index: 0, at: "2026-12-01T01:00:00.000Z", sizeTokens: 100, expectedImpactBps: 100, poolAddress: "P" },
      { index: 1, at: "2026-12-01T02:00:00.000Z", sizeTokens: 200, expectedImpactBps: 200, poolAddress: "P" },
    ],
    targetTokens: 300,
    plannedTokens: 300,
    shortfallTokens: 0,
    impactCapTokens: 200,
    slotsConsidered: 3,
    deadline: "2026-12-01T03:00:00.000Z",
  };
  it("carries a skipped tranche into the next and totals fills", () => {
    const s = reduceRun("r", [
      ev("mandate_confirmed", { mandate, wallet: "W" }, 1),
      ev("plan_created", { plan, context: {} }, 2),
      ev("guard_blocked", { trancheIndex: 0, result: { pass: false, guard: "priceGap", reason: "" }, trail: [], skipped: true }, 3),
      ev("fill_recorded", { trancheIndex: 1, tokensSold: 300, usdReceived: 290, at: "x" }, 4),
    ]);
    expect(s.tranches[0].status).toBe("skipped");
    expect(s.tranches[1].sizeTokens).toBe(300);
    expect(s.tranches[1].status).toBe("filled");
    expect(s.soldTokens).toBe(300);
    expect(s.proceedsUsd).toBe(290);
  });
  it("counts a repeated fill for the same tranche once", () => {
    const fill = { trancheIndex: 0, tokensSold: 100, usdReceived: 95, at: "x", signature: "S1" };
    const s = reduceRun("r", [
      ev("mandate_confirmed", { mandate, wallet: "W" }, 1),
      ev("plan_created", { plan, context: {} }, 2),
      ev("fill_recorded", fill, 3),
      ev("fill_recorded", fill, 4),
      ev("fill_recorded", { ...fill, trancheIndex: 1 }, 5),
    ]);
    expect(s.fills).toHaveLength(1);
    expect(s.soldTokens).toBe(100);
    expect(s.proceedsUsd).toBe(95);
    expect(s.tranches[1].status).toBe("pending");
    expect(s.version).toBe(5);
  });
  it("tracks a live submission until its fill or a cancel", () => {
    const base = [
      ev("mandate_confirmed", { mandate, wallet: "W", ownerTokenHash: "H" }, 1),
      ev("plan_created", { plan, context: {} }, 2),
      ev("tranche_sent", { trancheIndex: 0, status: "awaiting_signature", requestId: "R", transaction: "T", sizeTokens: 100, expectedImpactBps: 50 }, 3),
      ev("tick", { at: "2026-12-01T01:00:05.000Z", trancheIndex: 0, submitting: true, signature: "S1" }, 4),
    ];
    const waiting = reduceRun("r", base);
    expect(waiting.ownerTokenHash).toBe("H");
    expect(waiting.lastSubmission?.signature).toBe("S1");
    expect(waiting.pendingSignature?.trancheIndex).toBe(0);
    const filled = reduceRun("r", [...base, ev("fill_recorded", { trancheIndex: 0, tokensSold: 100, usdReceived: 95, at: "x", signature: "S1" }, 5)]);
    expect(filled.lastSubmission).toBeNull();
    expect(filled.pendingSignature).toBeNull();
    const cancelled = reduceRun("r", [...base, ev("run_control", { action: "cancel_signature" }, 5)]);
    expect(cancelled.lastSubmission).toBeNull();
    expect(cancelled.tranches[0].status).toBe("pending");
  });
  it("tracks a Blink handout as a submission with no signature yet", () => {
    const s = reduceRun("r", [
      ev("mandate_confirmed", { mandate, wallet: "W" }, 1),
      ev("plan_created", { plan, context: {} }, 2),
      ev("tranche_sent", { trancheIndex: 0, status: "awaiting_signature", requestId: "R", transaction: "T", sizeTokens: 100, expectedImpactBps: 50 }, 3),
      ev("tick", { at: "2026-12-01T01:00:05.000Z", trancheIndex: 0, submitting: true, blink: true, requestId: "R" }, 4),
    ]);
    expect(s.lastSubmission).toEqual({ trancheIndex: 0, signature: null, at: "2026-12-01T01:00:05.000Z", via: "blink" });
  });
  it("finds the next due tranche", () => {
    const s = reduceRun("r", [ev("plan_created", { plan, context: {} }, 1)]);
    expect(nextDueTranche(s, "2026-12-01T00:30:00.000Z")).toBeNull();
    expect(nextDueTranche(s, "2026-12-01T00:30:00.000Z", true)?.index).toBe(0);
    expect(nextDueTranche(s, "2026-12-01T01:30:00.000Z")?.index).toBe(0);
  });
});

describe("backtest", () => {
  it("compares sell-all, plan and hold on a flat market", () => {
    const start = Date.UTC(2026, 10, 20) / 1000;
    const candles: Candle[] = [];
    for (let t = start - 7 * 86400; t < start + 3 * 86400; t += 3600) candles.push([t, 1, 1, 1, 1, 10_000]);
    const r = backtest({
      mint: MINT,
      poolAddress: "P",
      positionTokens: 1000,
      startTs: start,
      mandate: { sellFraction: 1, deadlineHours: 72, maxImpactBps: 200, maxParticipationPct: 10 },
      candles,
      curveNow: curve,
      priceNowUsd: 1,
      liquidityNowUsd: 100_000,
      liquidityEvents: null,
    });
    const by = Object.fromEntries(r.strategies.map((s) => [s.name, s]));
    expect(by.sell_all_now.totalUsd).toBeCloseTo(900, 6);
    expect(by.hold.totalUsd).toBeCloseTo(1000, 6);
    expect(by.steward_plan.totalUsd).toBeCloseTo(980, 3);
    expect(by.steward_plan.vsSellAllBps).toBeCloseTo((980 / 900 - 1) * 10_000, 1);
    expect(r.depthSource).toBe("constant");
    expect(r.estimate).toBe(true);
  });
});
