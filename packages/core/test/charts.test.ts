import { describe, expect, it } from "vitest";
import { nearestIndex, poolPaySeries, runPriceSeries, type Candle, type FillRecord } from "../src";

describe("chart data", () => {
  it("turns quotes into price per token by share of the position, sorted, without zero sizes", () => {
    const s = poolPaySeries(
      [
        { tokens: 1000, outUsd: 400, impactBps: 6000 },
        { tokens: 1, outUsd: 1, impactBps: 0 },
        { tokens: 0, outUsd: 0, impactBps: 0 },
        { tokens: 250, outUsd: 200, impactBps: 2000 },
      ],
      1,
      1000,
    );
    expect(s.map((p) => p.sharePct)).toEqual([0.1, 25, 100]);
    expect(s.map((p) => p.priceUsd)).toEqual([1, 0.8, 0.4]);
    expect(s[2].underChartPct).toBeCloseTo(60);
    expect(poolPaySeries([{ tokens: 1, outUsd: 1, impactBps: 0 }], 0, 10)).toEqual([]);
  });

  it("keeps the candles in the run window with an hour of lead-in and marks each sale at its fill price", () => {
    const h = 3_600_000;
    const t0 = Date.parse("2026-12-01T10:00:00Z");
    const candles: Candle[] = [-3, -1, 0, 1, 2, 5].map((k) => [(t0 + k * h) / 1000, 1, 1, 1, k === 1 ? 0 : 1 + k / 10, 100]);
    const fill = { at: new Date(t0 + 1.5 * h).toISOString(), trancheIndex: 0, mode: "paper", tokensSold: 10, usdReceived: 9, fillPriceUsd: 0.9 } as FillRecord;
    const empty = { ...fill, tokensSold: 0 } as FillRecord;
    const { prices, fills } = runPriceSeries(candles, [fill, empty], t0, t0 + 3 * h);
    expect(prices.map((p) => (p.ts - t0) / h)).toEqual([-1, 0, 2]);
    expect(fills).toEqual([{ ts: t0 + 1.5 * h, priceUsd: 0.9, tokens: 10, usd: 9, index: 0, mode: "paper", signature: null }]);
  });

  it("finds the nearest x", () => {
    expect(nearestIndex([0, 10, 20], 14)).toBe(1);
    expect(nearestIndex([0, 10, 20], 16)).toBe(2);
    expect(nearestIndex([0, 10, 20], -5)).toBe(0);
    expect(nearestIndex([], 3)).toBe(-1);
  });
});
