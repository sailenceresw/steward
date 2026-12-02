import type { PoolTrade } from "./types";

/** Volume-weighted token price from pool trades. */
export function vwap(trades: PoolTrade[]): number | null {
  let vol = 0;
  let tokens = 0;
  for (const t of trades) {
    if (!(t.tokenPriceUsd > 0) || !(t.volumeUsd > 0)) continue;
    vol += t.volumeUsd;
    tokens += t.volumeUsd / t.tokenPriceUsd;
  }
  return tokens > 0 ? vol / tokens : null;
}

export type FillBenchmark = {
  bps: number;
  fillPriceUsd: number;
  vwapUsd: number;
  tradeCount: number;
};

/**
 * Signed bps of the fill price against the volume-weighted pool price over the same window.
 * For a sell, negative means the fill was worse than the market.
 */
export function fillBenchmarkBps(
  fill: { tokensSold: number; usdReceived: number },
  sameMinuteTrades: PoolTrade[],
): FillBenchmark | null {
  if (!(fill.tokensSold > 0)) return null;
  const v = vwap(sameMinuteTrades);
  if (v === null) return null;
  const fillPriceUsd = fill.usdReceived / fill.tokensSold;
  return { bps: (fillPriceUsd / v - 1) * 10_000, fillPriceUsd, vwapUsd: v, tradeCount: sameMinuteTrades.length };
}

/** Impact actually paid: fill price against the probe price at the time of the fill. */
export function realizedImpactBps(fillPriceUsd: number, probePriceUsd: number | null): number | null {
  if (!probePriceUsd) return null;
  return (1 - fillPriceUsd / probePriceUsd) * 10_000;
}
