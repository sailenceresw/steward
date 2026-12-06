import { describe, expect, it } from "vitest";
import {
  checkGrounding,
  guardChain,
  planVolumeCheck,
  medianHourlyVolume,
  planExit,
  traderStats,
  volumeConcentration,
  type Candle,
  type GuardContext,
  type Mandate,
  type TraderStats,
  type TraderTrade,
  type VolumeHour,
} from "../src";

const stats = (h1Traders: number, medianHourlyTraders: number | null, over: Partial<TraderStats> = {}): TraderStats => ({
  h1Traders,
  h1Trades: h1Traders * 3,
  h1Complete: true,
  medianHourlyTraders,
  coveredHours: 24,
  trades: 1000,
  ...over,
});
const hour = (volumeH1Usd: number | null, medianHourlyVolumeUsd: number | null, traders: TraderStats | null): VolumeHour => ({ volumeH1Usd, medianHourlyVolumeUsd, traders });

describe("volume concentration check", () => {
  it("flags only above 3x volume with traders under 1.2x", () => {
    // Median hour: $10,000 and 50 traders.
    expect(volumeConcentration(hour(30_100, 10_000, stats(59, 50))).status).toBe("flag");
    // Just under 3x volume: not a spike.
    expect(volumeConcentration(hour(29_900, 10_000, stats(59, 50))).status).toBe("clear");
    // Traders just over 1.2x: the crowd grew with the volume.
    expect(volumeConcentration(hour(30_100, 10_000, stats(61, 50))).status).toBe("clear");
  });

  it("says the volume looks concentrated, gives both ratios and caps at the median hour", () => {
    const r = volumeConcentration(hour(80_000, 10_000, stats(40, 50)));
    expect(r).toMatchObject({ status: "flag", capUsd: 10_000 });
    expect(r.volumeRatio).toBeCloseTo(8, 9);
    expect(r.traderRatio).toBeCloseTo(0.8, 9);
    expect(r.detail).toBe(
      "volume looks concentrated in few wallets: last hour volume is 8.0x the 24h median hour and unique traders are 0.8x the median hour, so the volume budget is capped at the 24h median hourly volume $10,000.00",
    );
    expect(r.detail.toLowerCase()).not.toContain("wash");
  });

  it("does not flag a news spike, where volume and the number of traders rise together", () => {
    const r = volumeConcentration(hour(120_000, 10_000, stats(400, 50)));
    expect(r.status).toBe("clear");
    expect(r.capUsd).toBeNull();
  });

  it("skips the check and says so when data is missing", () => {
    for (const v of [
      hour(80_000, 10_000, null),
      { ...hour(80_000, 10_000, null), tradersMissing: "the trades call failed" },
      hour(80_000, 10_000, stats(40, null, { coveredHours: 3 })),
      hour(80_000, null, stats(40, 50)),
      hour(null, 10_000, stats(40, 50)),
    ]) {
      const r = volumeConcentration(v);
      expect(r.status).toBe("unavailable");
      expect(r.capUsd).toBeNull();
      expect(r.detail).toMatch(/^volume concentration check unavailable: .*; the volume share limit still applies to last hour volume$/);
    }
    expect(volumeConcentration({ ...hour(1, 1, null), tradersMissing: "the trades call failed" }).detail).toContain("the trades call failed");
  });

  it("labels a partial last hour as from the last N trades", () => {
    const r = volumeConcentration(hour(80_000, 10_000, stats(40, 50, { h1Complete: false, h1Trades: 3000 })));
    expect(r.detail).toContain("unique traders (from the last 3000 trades) are 0.8x");
  });
});

describe("unique traders from trades", () => {
  const now = 1_800_000_000;
  // n distinct traders in hour k (0 is the last hour), each trading twice.
  const hourTrades = (k: number, n: number, prefix = `h${k}`): TraderTrade[] =>
    Array.from({ length: n }, (_, i) => [
      { ts: now - k * 3600 - 10 - i, trader: `${prefix}-${i}` },
      { ts: now - k * 3600 - 20 - i, trader: `${prefix}-${i}` },
    ]).flat();

  it("counts distinct wallets in the last hour and the median per hour over 24", () => {
    const trades = [...hourTrades(0, 5), ...Array.from({ length: 23 }, (_, j) => hourTrades(j + 1, j % 2 ? 10 : 20)).flat()];
    const s = traderStats(trades, now, true);
    expect(s).toMatchObject({ h1Traders: 5, h1Trades: 10, h1Complete: true, coveredHours: 24 });
    // 12 hours of 20, 11 of 10 and one of 5: the two middle values are 10 and 20.
    expect(s.medianHourlyTraders).toBe(15);
  });

  it("uses only the hours the trades fully cover when the pages run out", () => {
    // Trades reach back 4.5 hours: hours 0 to 3 are covered, too few for a median.
    const trades = [0, 1, 2, 3].flatMap((k) => hourTrades(k, 8)).concat([{ ts: now - 4.5 * 3600, trader: "old" }]);
    const s = traderStats(trades, now, false);
    expect(s.coveredHours).toBe(4);
    expect(s.medianHourlyTraders).toBeNull();
    expect(s.h1Complete).toBe(true);
    // Trades that do not reach back an hour: the last hour is partial.
    const partial = traderStats(hourTrades(0, 3).map((t) => ({ ...t, ts: now - 30 })), now, false);
    expect(partial.h1Complete).toBe(false);
    expect(partial.coveredHours).toBe(0);
  });

  it("takes the median of the last 24 full hourly candles", () => {
    const start = now - (now % 3600) - 30 * 3600;
    const candles: Candle[] = Array.from({ length: 31 }, (_, i) => [start + i * 3600, 1, 1, 1, 1, i < 7 ? 1e9 : (i % 3) * 100 + 100]);
    // The last candle is the current partial hour and is left out; the oldest seven are outside 24 hours.
    expect(medianHourlyVolume(candles, now)).toBe(200);
    expect(medianHourlyVolume(candles.slice(-4), now)).toBeNull();
  });
});

describe("volume concentration in the guard chain and the planner", () => {
  const mandate: Mandate = { tokenMint: "MINT", sellFraction: 1, deadlineHours: 3, maxImpactBps: 200, maxParticipationPct: 10, mode: "paper" };
  const ctx: GuardContext = {
    mandate,
    trancheIndex: 0,
    sizeTokens: 1500,
    trancheUsd: 1500,
    now: "2026-12-01T01:00:00.000Z",
    deadline: "2026-12-01T03:30:00.000Z",
    probePriceUsd: 1,
    marketPriceUsd: 1,
    freshImpactBps: 100,
    lastHourVolumeUsd: 80_000,
    holderAlarm: false,
    alarmAcknowledged: false,
    killSwitch: false,
    effectiveMaxImpactBps: 200,
    effectiveMaxParticipationPct: 10,
  };
  const run = guardChain();

  it("caps the volume share at the median hour when flagged", () => {
    // $1,500 is under 10% of $80,000 but over 10% of the $10,000 median hour.
    expect(run(ctx).result.pass).toBe(true);
    const r = run({ ...ctx, volume: hour(80_000, 10_000, stats(40, 50)) });
    expect(r.result).toMatchObject({ pass: false, guard: "participationCap" });
    const reason = (r.result as { reason: string }).reason;
    expect(reason).toContain("of the capped volume budget $10,000.00 (last hour volume $80,000.00)");
    expect(reason).toContain("volume looks concentrated in few wallets");
    // A small tranche still passes, with the note in the trail.
    const small = run({ ...ctx, trancheUsd: 900, volume: hour(80_000, 10_000, stats(40, 50)) });
    expect(small.result.pass).toBe(true);
    expect(small.trail.find((t) => t.guard === "participationCap")!.detail).toMatch(/^volume looks concentrated/);
  });

  it("keeps the volume share limit when trader data is missing, and notes the skipped check", () => {
    const r = run({ ...ctx, volume: hour(80_000, 10_000, null) });
    expect(r.result.pass).toBe(true);
    const t = r.trail.find((x) => x.guard === "participationCap")!;
    expect(t).toMatchObject({ pass: true });
    expect(t.unavailable).toBeUndefined();
    expect(t.detail).toMatch(/^volume concentration check unavailable/);
    expect(run({ ...ctx, trancheUsd: 9000, volume: hour(80_000, 10_000, null) }).result).toMatchObject({ pass: false, guard: "participationCap" });
  });

  it("lets the planner cap each hour's volume", () => {
    const impact = { impactAt: () => 10, maxTokensForImpact: () => 1e12 };
    const profile = { hourlyUsd: new Array(24).fill(100_000), samples: new Array(24).fill(7), dailyUsd: 2_400_000, busiestHours: [...Array(24).keys()] };
    const base = { mandate: { ...mandate, deadlineHours: 4 }, positionTokens: 1e9, priceUsd: 1, impact, profile, now: "2026-12-01T00:00:00.000Z", poolAddress: "P" };
    expect(planExit(base).tranches[0].sizeTokens).toBeCloseTo(10_000, 6);
    expect(planExit({ ...base, volumeCapUsd: 20_000 }).tranches[0].sizeTokens).toBeCloseTo(2_000, 6);
    expect(planExit({ ...base, volumeCapUsd: null }).tranches[0].sizeTokens).toBeCloseTo(10_000, 6);
  });
});

describe("the plan page note", () => {
  const at = "2026-12-01T00:00:00.000Z";
  it("grounds every figure through value references", () => {
    const p = planVolumeCheck(volumeConcentration(hour(80_000, 10_000, stats(40, 50))), [], at, "POOL");
    expect(p).toMatchObject({ status: "flag", capUsd: 10_000 });
    const known = new Set(p.note!.values.map((v) => v.id));
    expect(checkGrounding(p.note!.text, known)).toEqual({ ok: true });
    expect(p.note!.text).toMatch(/^Volume looks concentrated in few wallets/);
    expect(p.note!.values.map((v) => v.value)).toEqual([8, 0.8, 10_000]);
  });

  it("says the check was skipped when data is missing, and says nothing when clear", () => {
    const skipped = planVolumeCheck(volumeConcentration(hour(80_000, 10_000, null)), [], at, "POOL");
    expect(skipped).toMatchObject({ status: "unavailable", capUsd: null });
    expect(checkGrounding(skipped.note!.text, new Set())).toEqual({ ok: true });
    expect(planVolumeCheck(volumeConcentration(hour(12_000, 10_000, stats(55, 50))), [], at, "POOL")).toEqual({ status: "clear", capUsd: null, note: null });
    // A busy pool whose ten pages cover two hours, and a pool that was quiet most of the day.
    const busy = planVolumeCheck(volumeConcentration(hour(80_000, 10_000, stats(85, null, { coveredHours: 2, trades: 3000 }))), [], at, "POOL");
    expect(busy.note!.text).toContain("trades too often to read a full day of trades");
    const quiet = volumeConcentration(hour(80_000, 10_000, stats(3, 0)));
    expect(quiet).toMatchObject({ status: "unavailable", missing: "quiet" });
    expect(volumeConcentration(hour(80_000, 10_000, stats(85, null, { coveredHours: 1, trades: 3000 }))).detail).toContain("the 3000 trades read cover 1 full hour, fewer than");
  });
});
