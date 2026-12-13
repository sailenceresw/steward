import type { Candle } from "./types";

export const CHART_INTERVALS = ["1m", "2m", "5m", "10m", "15m", "30m", "1h", "4h", "1d", "1w", "1M", "1y"] as const;
export type ChartInterval = (typeof CHART_INTERVALS)[number];

/** Calendar periods that are not a fixed number of seconds from the epoch. */
export type ChartPeriod = "week" | "month" | "year";

/** CoinGecko answers at most six months of candles in one request. */
export const DAYS_PER_PAGE = 180;

/** Candles drawn for one interval. More are too thin to see on a phone. */
export const CHART_CANDLES = 60;

/**
 * The CoinGecko pool OHLCV request behind each interval. CoinGecko has no 2, 10 or 30 minute
 * candles, so those are built from `group` of the next size down.
 */
export const CHART_FEEDS: Record<
  ChartInterval,
  { timeframe: "minute" | "hour" | "day"; aggregate: number; group: number; period?: ChartPeriod; pages?: number }
> = {
  "1m": { timeframe: "minute", aggregate: 1, group: 1 },
  "2m": { timeframe: "minute", aggregate: 1, group: 2 },
  "5m": { timeframe: "minute", aggregate: 5, group: 1 },
  "10m": { timeframe: "minute", aggregate: 5, group: 2 },
  "15m": { timeframe: "minute", aggregate: 15, group: 1 },
  "30m": { timeframe: "minute", aggregate: 15, group: 2 },
  "1h": { timeframe: "hour", aggregate: 1, group: 1 },
  "4h": { timeframe: "hour", aggregate: 4, group: 1 },
  "1d": { timeframe: "day", aggregate: 1, group: 1 },
  // Built from daily candles, read page by page. Twelve pages reach past September 2021,
  // where CoinGecko's pool history starts.
  "1w": { timeframe: "day", aggregate: 1, group: 1, period: "week", pages: 3 },
  "1M": { timeframe: "day", aggregate: 1, group: 1, period: "month", pages: 12 },
  "1y": { timeframe: "day", aggregate: 1, group: 1, period: "year", pages: 12 },
};

/** When the bucket holding `ts` starts, in UTC. Weeks start on Monday, as on an exchange. */
export function bucketStart(ts: number, size: number | ChartPeriod): number {
  if (typeof size === "number") return Math.floor(ts / size) * size;
  // 1 January 1970 was a Thursday, so the first Monday is four days in.
  if (size === "week") return Math.floor((ts - 4 * 86_400) / 604_800) * 604_800 + 4 * 86_400;
  const date = new Date(ts * 1000);
  return Date.UTC(date.getUTCFullYear(), size === "year" ? 0 : date.getUTCMonth(), 1) / 1000;
}

/**
 * Merges candles into buckets of `size` seconds or a calendar period, cut on the clock as an exchange does, so a 10 minute
 * candle starts at :00, :10, :20. Input must be oldest first. Each bucket keeps the first open,
 * the last close, the highest high, the lowest low and the summed volume.
 */
export function groupCandles(candles: Candle[], size: number | ChartPeriod): Candle[] {
  const out: Candle[] = [];
  for (const [ts, open, high, low, close, volume] of candles) {
    const start = bucketStart(ts, size);
    const last = out[out.length - 1];
    if (last && last[0] === start) {
      out[out.length - 1] = [start, last[1], Math.max(last[2], high), Math.min(last[3], low), close, last[5] + volume];
    } else {
      out.push([start, open, high, low, close, volume]);
    }
  }
  return out;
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
