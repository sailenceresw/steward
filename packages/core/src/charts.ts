import type { CurvePoint } from "./impact";
import type { FillRecord } from "./events";
import type { Candle } from "./types";

/** One quoted sale size on the "what the pool pays" chart. */
export type PoolPayPoint = {
  /** Size of the sale as a share of the whole position, 0 to 100. */
  sharePct: number;
  tokens: number;
  outUsd: number;
  /** Average price per token this one sale would get. */
  priceUsd: number;
  /** How far that price sits under the chart price, in percent. Negative when the pool pays more. */
  underChartPct: number;
};

/**
 * The price per token Jupiter would pay at each quoted size, set against the chart price.
 * Every point is a quote from the report, so the chart draws nothing that was not quoted.
 */
export function poolPaySeries(points: CurvePoint[], chartPriceUsd: number, positionTokens: number): PoolPayPoint[] {
  if (!(positionTokens > 0) || !(chartPriceUsd > 0)) return [];
  return points
    .filter((p) => p.tokens > 0 && p.outUsd >= 0)
    .sort((a, b) => a.tokens - b.tokens)
    .map((p) => {
      const priceUsd = p.outUsd / p.tokens;
      return {
        sharePct: Math.min(100, (100 * p.tokens) / positionTokens),
        tokens: p.tokens,
        outUsd: p.outUsd,
        priceUsd,
        underChartPct: 100 * (1 - priceUsd / chartPriceUsd),
      };
    });
}

export type PricePoint = { ts: number; close: number; volumeUsd: number };
export type FillMark = { ts: number; priceUsd: number; tokens: number; usd: number; index: number; mode: "paper" | "live"; signature: string | null };

/**
 * Hourly closes for the hours a run covers (with a lead-in before it starts), and its sales at
 * the price each one got. Candles with no price are dropped rather than drawn at zero.
 */
export function runPriceSeries(candles: Candle[], fills: FillRecord[], fromMs: number, toMs: number): { prices: PricePoint[]; fills: FillMark[] } {
  const prices = candles
    .filter((c) => c[0] * 1000 >= fromMs - 3_600_000 && c[0] * 1000 <= toMs && c[4] > 0)
    .map((c) => ({ ts: c[0] * 1000, close: c[4], volumeUsd: c[5] }))
    .sort((a, b) => a.ts - b.ts);
  const marks = fills
    .filter((f) => f.tokensSold > 0 && f.fillPriceUsd > 0)
    .map((f) => ({ ts: Date.parse(f.at), priceUsd: f.fillPriceUsd, tokens: f.tokensSold, usd: f.usdReceived, index: f.trancheIndex, mode: f.mode, signature: f.signature ?? null }))
    .sort((a, b) => a.ts - b.ts);
  return { prices, fills: marks };
}

/** Index of the item whose x is closest to `x`. Items must be sorted by x. */
export function nearestIndex(xs: number[], x: number): number {
  if (xs.length === 0) return -1;
  let lo = 0;
  let hi = xs.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (xs[mid] <= x) lo = mid;
    else hi = mid;
  }
  return Math.abs(xs[hi] - x) < Math.abs(xs[lo] - x) ? hi : lo;
}
