import type { Candle, Holder, Quote } from "./types";

/** Value if the whole position were sold now, from the Jupiter quote at full size. */
export function realisableValue(
  quotes: Quote[],
  positionTokens: number,
): { realisableUsd: number | null; fullSizeQuote: Quote | null } {
  const full = quotes.find((q) => Math.abs(q.inTokens - positionTokens) <= positionTokens * 0.001);
  if (!full || !(full.outUsd > 0)) return { realisableUsd: null, fullSizeQuote: null };
  return { realisableUsd: full.outUsd, fullSizeQuote: full };
}

/** Haircut of realisable value against marked value, in bps. Positive means you get less than the mark. */
export function haircutBps(markedUsd: number, realisableUsd: number | null): number | null {
  if (realisableUsd === null || !(markedUsd > 0)) return null;
  return 10_000 * (1 - realisableUsd / markedUsd);
}

export type VolumeProfile = {
  /** Average USD volume for each UTC hour of the day, index 0 to 23. */
  hourlyUsd: number[];
  samples: number[];
  dailyUsd: number;
  /** Hours of day sorted from busiest to quietest. */
  busiestHours: number[];
};

/** Average volume per UTC hour of day from hourly candles. Empty hours count as zero when present as candles. */
export function volumeProfile(candles: Candle[], scale = 1): VolumeProfile {
  const sums = new Array(24).fill(0);
  const samples = new Array(24).fill(0);
  for (const c of candles) {
    const hour = new Date(c[0] * 1000).getUTCHours();
    sums[hour] += c[5];
    samples[hour] += 1;
  }
  const hourlyUsd = sums.map((s, h) => (samples[h] ? (s / samples[h]) * scale : 0));
  const busiestHours = [...hourlyUsd.keys()].sort((a, b) => hourlyUsd[b] - hourlyUsd[a] || a - b);
  return { hourlyUsd, samples, dailyUsd: hourlyUsd.reduce((a, b) => a + b, 0), busiestHours };
}

export type DaysToExit = {
  days: number;
  dailyCapacityUsd: number;
  perHourCapacityUsd: number[];
  binding: "impact" | "participation" | "both";
};

/**
 * Days needed to sell `positionUsd` while each hour stays under both caps:
 * the impact cap (USD size that keeps impact under the limit) and the
 * participation cap (a share of that hour's typical volume).
 * Returns Infinity when the pool has no volume.
 */
export function daysToExit(
  positionUsd: number,
  hourlyVolumeUsd: number[],
  maxParticipationPct: number,
  impactCapUsd: number,
): DaysToExit {
  let impactHours = 0;
  let partHours = 0;
  const perHourCapacityUsd = hourlyVolumeUsd.map((v) => {
    const part = (maxParticipationPct / 100) * v;
    if (impactCapUsd < part) impactHours++;
    else partHours++;
    return Math.max(0, Math.min(impactCapUsd, part));
  });
  const daily = perHourCapacityUsd.reduce((a, b) => a + b, 0);
  const binding = impactHours === 0 ? "participation" : partHours === 0 ? "impact" : "both";
  if (!(daily > 0)) return { days: Infinity, dailyCapacityUsd: 0, perHourCapacityUsd, binding };
  return { days: positionUsd / daily, dailyCapacityUsd: daily, perHourCapacityUsd, binding };
}

export type HolderRace = {
  shareNowPct: number;
  shareThenPct: number;
  deltaPp: number;
  sellers: number;
  considered: number;
  flagged: boolean;
};

/**
 * Change in the top holders' combined share over the window.
 * `netChange` is each holder's net token change over the window (transfers in minus out,
 * which includes swaps), so their holding at the start was amount minus netChange.
 * Pool and LP accounts are excluded because their balance moves with every trade.
 */
export function holderRace(
  holders: Holder[],
  netChange: Record<string, number>,
  opts: { exclude?: Set<string>; thresholdPp?: number; top?: number } = {},
): HolderRace | null {
  const thresholdPp = opts.thresholdPp ?? 2;
  const eligible = holders
    .filter((h) => !opts.exclude?.has(h.address) && !/\b(lp|pool|amm)\b/i.test(h.label ?? ""))
    .slice(0, opts.top ?? 10);
  const ref = holders.find((h) => h.percentage > 0 && h.amount > 0);
  if (!ref || eligible.length === 0) return null;
  const supply = ref.amount / (ref.percentage / 100);
  let now = 0;
  let then = 0;
  let sellers = 0;
  for (const h of eligible) {
    const change = netChange[h.address] ?? 0;
    const before = Math.max(0, h.amount - change);
    now += h.amount;
    then += before;
    if (change < 0 && -change > before * 0.01) sellers++;
  }
  const shareNowPct = (100 * now) / supply;
  const shareThenPct = (100 * then) / supply;
  const deltaPp = shareNowPct - shareThenPct;
  return { shareNowPct, shareThenPct, deltaPp, sellers, considered: eligible.length, flagged: deltaPp <= -thresholdPp };
}

/** Kill-test exit score: higher means harder to exit. Transparent additive form. */
export function exitScore(args: { impactBps: number; daysToExit: number; holderDeltaPp: number | null }): number {
  const days = Number.isFinite(args.daysToExit) ? Math.min(args.daysToExit, 30) : 30;
  const holder = args.holderDeltaPp !== null && args.holderDeltaPp < 0 ? -args.holderDeltaPp : 0;
  return args.impactBps / 100 + 2 * days + 3 * holder;
}
