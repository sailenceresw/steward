import { ImpactCurve } from "./impact";
import { daysToExit, exitScore, haircutBps, volumeProfile } from "./metrics";
import type { Candle, ExitRow, HolderRace, ImpactSource, Quote } from "./types";

export type RowInput = {
  mint: string;
  symbol: string;
  name: string;
  balanceTokens: number;
  priceUsd: number;
  quotes: Quote[];
  impactSource: ImpactSource;
  candles: Candle[];
  reserveUsd: number | null;
  volumeH1Usd: number | null;
  volumeH24Usd: number | null;
  priceChange1hPct?: number | null;
  priceChange24hPct?: number | null;
  poolAddress: string | null;
  holder: HolderRace | null;
  lpRemovedPct: number | null;
  maxImpactBps?: number;
  maxParticipationPct?: number;
};

const DEFAULT_IMPACT_BPS = 200;
const DEFAULT_PARTICIPATION = 10;

export function buildExitRow(input: RowInput): Omit<ExitRow, "quoteRank" | "exitRank" | "harderThanQuote"> {
  const quotedUsd = input.balanceTokens * input.priceUsd;
  let curve: ImpactCurve | null = null;
  try {
    curve = input.quotes.length ? new ImpactCurve(input.quotes, input.impactSource) : null;
  } catch {
    curve = null;
  }
  const full = input.quotes.find((q) => Math.abs(q.inTokens - input.balanceTokens) <= input.balanceTokens * 0.001);
  const realisableUsd = full && full.outUsd > 0 ? full.outUsd : curve ? curve.proceedsUsd(input.balanceTokens) : null;
  const impactAtFullBps = curve ? curve.impactAt(input.balanceTokens) : null;
  const capBps = input.maxImpactBps ?? DEFAULT_IMPACT_BPS;
  const part = input.maxParticipationPct ?? DEFAULT_PARTICIPATION;
  const impactCapUsd = curve ? curve.maxTokensForImpact(capBps) * curve.refPriceUsd : null;
  let days: number | null = null;
  let daily: number | null = null;
  if (input.candles.length > 0 && impactCapUsd !== null) {
    const profile = volumeProfile(input.candles);
    const d = daysToExit(quotedUsd, profile.hourlyUsd, part, impactCapUsd);
    days = Number.isFinite(d.days) ? d.days : null;
    daily = d.dailyCapacityUsd;
  }
  return {
    mint: input.mint,
    symbol: input.symbol,
    name: input.name,
    balanceTokens: input.balanceTokens,
    priceUsd: input.priceUsd,
    quotedUsd,
    realisableUsd,
    haircutBps: haircutBps(quotedUsd, realisableUsd),
    impactAtFullBps,
    daysToExit: days,
    dailyCapacityUsd: daily,
    reserveUsd: input.reserveUsd,
    volumeH1Usd: input.volumeH1Usd,
    volumeH24Usd: input.volumeH24Usd,
    priceChange1hPct: input.priceChange1hPct ?? null,
    priceChange24hPct: input.priceChange24hPct ?? null,
    poolAddress: input.poolAddress,
    holder: input.holder,
    lpRemovedPct: input.lpRemovedPct,
    impactSource: input.impactSource,
  };
}

/** Quote rank is impact alone. Exit rank adds days and the holder race. A token that climbs is harder than its quote. */
export function rankLadder(rows: Array<Omit<ExitRow, "quoteRank" | "exitRank" | "harderThanQuote">>): ExitRow[] {
  const quoteOrder = [...rows].sort((a, b) => (b.impactAtFullBps ?? -1) - (a.impactAtFullBps ?? -1) || a.mint.localeCompare(b.mint));
  const exitOrder = [...rows].sort(
    (a, b) =>
      exitScore({ impactBps: b.impactAtFullBps, daysToExit: b.daysToExit, holderDeltaPp: b.holder?.deltaPp ?? null }) -
        exitScore({ impactBps: a.impactAtFullBps, daysToExit: a.daysToExit, holderDeltaPp: a.holder?.deltaPp ?? null }) ||
      a.mint.localeCompare(b.mint),
  );
  const quoteRank = new Map(quoteOrder.map((r, i) => [r.mint, i + 1]));
  const exitRank = new Map(exitOrder.map((r, i) => [r.mint, i + 1]));
  return rows.map((r) => {
    const q = quoteRank.get(r.mint) ?? rows.length;
    const e = exitRank.get(r.mint) ?? rows.length;
    return { ...r, quoteRank: q, exitRank: e, harderThanQuote: e < q };
  });
}
