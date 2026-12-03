import type { Candle, RunState, Source } from "@steward/core";
import { getAdapters } from "@steward/adapters";

export const CHART_LEAD_MS = 12 * 3_600_000;

/**
 * Hourly pool candles from Coingecko covering a run and the twelve hours before it, for the run's
 * price chart. Null when the run has no pool or Coingecko has nothing for it.
 */
export async function runPriceCandles(s: RunState): Promise<{ candles: Candle[]; source: Source; startMs: number; endMs: number } | null> {
  const pool = s.context?.poolAddress;
  const mint = s.mandate?.tokenMint;
  const startMs = Date.parse(s.createdAt ?? s.plan?.tranches[0]?.at ?? "");
  if (!pool || !mint || !Number.isFinite(startMs)) return null;
  const endMs = s.finished ? Date.parse(s.finished.at) : Date.now();
  const hours = Math.min(1000, Math.max(24, Math.ceil((endMs - startMs + CHART_LEAD_MS) / 3_600_000) + 2));
  // A finished run's window is fixed, so ask for the hours up to its end.
  const before = s.finished ? Math.ceil(endMs / 1000) + 3600 : undefined;
  const c = await getAdapters().coingecko.poolOhlcvHourly(pool, mint, hours, before).catch(() => null);
  return c && c.value.length ? { candles: c.value, source: c.source, startMs, endMs } : null;
}
