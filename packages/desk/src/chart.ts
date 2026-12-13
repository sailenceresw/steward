import type { Candle } from "./types";

export const CHART_RANGES = ["1H", "24H", "7D", "30D"] as const;
export type ChartRange = (typeof CHART_RANGES)[number];

/** The CoinGecko pool OHLCV request behind each range. */
export const CHART_WINDOWS: Record<ChartRange, { timeframe: "minute" | "hour"; aggregate: number; limit: number }> = {
  "1H": { timeframe: "minute", aggregate: 1, limit: 60 },
  "24H": { timeframe: "minute", aggregate: 15, limit: 96 },
  "7D": { timeframe: "hour", aggregate: 1, limit: 168 },
  "30D": { timeframe: "hour", aggregate: 4, limit: 180 },
};

/**
 * Merges neighbouring candles so at most `max` are drawn. Each merged candle keeps the first
 * time and open, the last close, the highest high, the lowest low and the summed volume.
 * Grouping runs from the newest candle back, so the latest one is never a thin leftover.
 */
export function bucketCandles(candles: Candle[], max: number): Candle[] {
  if (max < 1 || candles.length <= max) return candles;
  const size = Math.ceil(candles.length / max);
  const out: Candle[] = [];
  for (let end = candles.length; end > 0; end -= size) {
    const group = candles.slice(Math.max(0, end - size), end);
    out.push([
      group[0]![0],
      group[0]![1],
      Math.max(...group.map((c) => c[2])),
      Math.min(...group.map((c) => c[3])),
      group[group.length - 1]![4],
      group.reduce((sum, c) => sum + c[5], 0),
    ]);
  }
  return out.reverse();
}

/** Price range to draw, padded so the line never touches an edge. A flat series still gets height. */
export function priceDomain(candles: Candle[]): [number, number] {
  if (candles.length === 0) return [0, 1];
  const low = Math.min(...candles.map((c) => c[3]));
  const high = Math.max(...candles.map((c) => c[2]));
  const span = Math.max(high - low, high * 0.01) || 1;
  return [Math.max(0, low - span * 0.08), high + span * 0.08];
}

/** Which of `count` equal-width slots a touch at `x` falls in. -1 when there is nothing to touch. */
export function slotAt(x: number, width: number, count: number): number {
  if (count < 1 || !(width > 0)) return -1;
  return Math.max(0, Math.min(count - 1, Math.floor((x / width) * count)));
}

/** Percent change from the first open to the last close. Null without a starting price. */
export function changePct(candles: Candle[]): number | null {
  const open = candles[0]?.[1];
  if (!open || !(open > 0)) return null;
  return (candles[candles.length - 1]![4] / open - 1) * 100;
}
