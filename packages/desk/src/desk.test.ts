import { describe, expect, it } from "vitest";
import { paperQuotes, ImpactCurve } from "./impact";
import { buildExitRow, rankLadder } from "./ladder";
import { daysToExit, haircutBps, holderRace } from "./metrics";
import { planExit } from "./plan";
import { runGuards, type GuardContext } from "./guards";
import { parseRule } from "./rules";
import type { Mandate } from "./types";

const mandate: Mandate = {
  tokenMint: "MintThin",
  sellFraction: 1,
  deadlineHours: 6,
  maxImpactBps: 200,
  maxParticipationPct: 10,
  mode: "judge",
};

function ctx(over: Partial<GuardContext> = {}): GuardContext {
  return {
    mandate,
    now: "2026-12-07T12:00:00.000Z",
    deadline: "2026-12-08T12:00:00.000Z",
    trancheUsd: 50,
    probePriceUsd: 1,
    marketPriceUsd: 1,
    freshImpactBps: 40,
    lastHourVolumeUsd: 10_000,
    liquidity: { kind: "events", addedUsd: 100, removedUsd: 50, depthNowUsd: 20_000 },
    holderAlarm: false,
    alarmAcknowledged: false,
    killSwitch: false,
    paperPriceGap: false,
    ...over,
  };
}

describe("exit ladder", () => {
  it("shows a thin pool clearing less than the quoted value", () => {
    const quotes = paperQuotes(1_000_000, 0.01, 4_000);
    const row = buildExitRow({
      mint: "Thin",
      symbol: "THIN",
      name: "Thin",
      balanceTokens: 1_000_000,
      priceUsd: 0.01,
      quotes,
      impactSource: "paper-reserve",
      candles: Array.from({ length: 24 }, (_, h) => [1_700_000_000 + h * 3600, 0.01, 0.01, 0.01, 0.01, 100] as [number, number, number, number, number, number]),
      reserveUsd: 4_000,
      volumeH1Usd: 100,
      volumeH24Usd: 2_400,
      poolAddress: "pool",
      holder: null,
      lpRemovedPct: null,
    });
    expect(row.quotedUsd).toBeCloseTo(10_000);
    expect(row.realisableUsd!).toBeLessThan(row.quotedUsd * 0.2);
    expect(row.haircutBps!).toBeGreaterThan(8_000);
    expect(haircutBps(100, 80)).toBeCloseTo(2_000);
  });

  it("marks a token harder than its quote when days and holders dominate", () => {
    const easy = buildExitRow({
      mint: "Easy",
      symbol: "EASY",
      name: "Easy",
      balanceTokens: 10,
      priceUsd: 1,
      quotes: [
        { inTokens: 1, outUsd: 1 },
        { inTokens: 10, outUsd: 9.5 },
      ],
      impactSource: "jupiter",
      candles: Array.from({ length: 24 }, (_, h) => [1_700_000_000 + h * 3600, 1, 1, 1, 1, 50_000] as [number, number, number, number, number, number]),
      reserveUsd: 1_000_000,
      volumeH1Usd: 50_000,
      volumeH24Usd: 1_000_000,
      poolAddress: "p",
      holder: { shareNowPct: 20, shareThenPct: 20, deltaPp: 0, sellers: 0, considered: 3, flagged: false },
      lpRemovedPct: 0,
    });
    const slow = buildExitRow({
      mint: "Slow",
      symbol: "SLOW",
      name: "Slow",
      balanceTokens: 10,
      priceUsd: 1,
      quotes: [
        { inTokens: 1, outUsd: 1 },
        { inTokens: 10, outUsd: 9.9 },
      ],
      impactSource: "jupiter",
      candles: Array.from({ length: 24 }, (_, h) => [1_700_000_000 + h * 3600, 1, 1, 1, 1, 1] as [number, number, number, number, number, number]),
      reserveUsd: 100_000,
      volumeH1Usd: 1,
      volumeH24Usd: 24,
      poolAddress: "p2",
      holder: { shareNowPct: 40, shareThenPct: 50, deltaPp: -10, sellers: 4, considered: 5, flagged: true },
      lpRemovedPct: 1,
    });
    const ranked = rankLadder([easy, slow]);
    const slowRow = ranked.find((r) => r.mint === "Slow")!;
    expect(slowRow.harderThanQuote).toBe(true);
    expect(slowRow.exitRank).toBe(1);
    expect(slowRow.quoteRank).toBe(2);
  });
});

describe("planner and days", () => {
  it("refuses to put more than the impact cap into one hour", () => {
    const curve = new ImpactCurve(paperQuotes(100_000, 1, 10_000), "paper-reserve");
    const hourly = new Array(24).fill(5_000);
    const plan = planExit({
      mandate,
      positionTokens: 100_000,
      priceUsd: 1,
      impact: curve,
      hourlyUsd: hourly,
      now: "2026-12-07T12:10:00.000Z",
      poolAddress: "pool",
    });
    expect(plan.tranches.length).toBeGreaterThan(0);
    for (const t of plan.tranches) expect(t.expectedImpactBps).toBeLessThanOrEqual(200 + 1e-6);
    const days = daysToExit(100_000, hourly, 10, curve.maxTokensForImpact(200));
    expect(days.days).toBeGreaterThan(1);
  });
});

describe("guards", () => {
  it("passes a clean judge-mode tranche and blocks a price gap", () => {
    const ok = runGuards(ctx({ paperPriceGap: true }));
    expect(ok.pass).toBe(true);
    if (ok.pass) expect(ok.trail.find((t) => t.guard === "priceGap")?.detail).toMatch(/Jupiter has no devnet/);

    const gap = runGuards(ctx({ probePriceUsd: 1.5, marketPriceUsd: 1 }));
    expect(gap.pass).toBe(false);
    if (!gap.pass) expect(gap.guard).toBe("priceGap");
  });

  it("blocks an LP pull and pauses on the holder alarm", () => {
    const pull = runGuards(ctx({ liquidity: { kind: "events", addedUsd: 0, removedUsd: 5_000, depthNowUsd: 10_000 } }));
    expect(pull.pass).toBe(false);
    if (!pull.pass) expect(pull.guard).toBe("lpPull");

    const holders = runGuards(ctx({ holderAlarm: true }));
    expect(holders.pass).toBe(false);
    if (!holders.pass) expect(holders.action).toBe("pause");

    const acked = runGuards(ctx({ holderAlarm: true, alarmAcknowledged: true }));
    expect(acked.pass).toBe(true);
  });

  it("does not block when liquidity events were not gathered", () => {
    const missing = runGuards(ctx({ liquidity: { kind: "unavailable", reason: "not tracked" } }));
    expect(missing.pass).toBe(true);
    if (missing.pass) expect(missing.trail.find((t) => t.guard === "lpPull")?.unavailable).toBe(true);
  });
});

describe("rules", () => {
  it("reads the pocket example", () => {
    const r = parseRule("sell all within 2 hours, never lose more than 2% to impact", {
      holdings: [{ symbol: "THIN", mint: "MintThin" }],
      selectedMint: "MintThin",
      mode: "judge",
    });
    expect(r.kind).toBe("mandate");
    if (r.kind === "mandate") {
      expect(r.mandate.deadlineHours).toBe(2);
      expect(r.mandate.maxImpactBps).toBe(200);
      expect(r.mandate.sellFraction).toBe(1);
      expect(r.mandate.mode).toBe("judge");
    }
  });

  it("asks when the deadline is missing", () => {
    const r = parseRule("sell half", { holdings: [], selectedMint: "MintThin", mode: "judge" });
    expect(r.kind).toBe("question");
  });
});

describe("holder race", () => {
  it("flags holders who cut their share", () => {
    const race = holderRace(
      [
        { address: "a", label: null, amount: 80, percentage: 8 },
        { address: "b", label: "raydium pool", amount: 400, percentage: 40 },
      ],
      { a: -30, b: 10 },
    );
    expect(race?.considered).toBe(1);
    expect(race?.flagged).toBe(true);
    expect(race?.sellers).toBe(1);
  });
});
