import type { Candle, Holder, HolderRace } from "./types";

export function haircutBps(quotedUsd: number, realisableUsd: number | null): number | null {
  if (realisableUsd === null || !(quotedUsd > 0)) return null;
  return 10_000 * (1 - realisableUsd / quotedUsd);
}

export type ExitCostTotal = {
  /** Sum of quoted value: what the wallet says the tokens are worth. */
  walletSaysUsd: number;
  /** Sum of exit value: what selling each whole position would clear. */
  cashOutUsd: number;
  exitCostUsd: number;
  /** Exit cost as a share of what the wallet says. Null when nothing could be costed. */
  exitCostBps: number | null;
  /** Rows with no exit value. They are left out of all three sums, not counted as zero. */
  leftOut: number;
  /** The token whose sale costs the most dollars. Null when no row loses anything. */
  worstMint: string | null;
};

/** Portfolio totals for the Exit cost headline. A row with no exit value cannot be costed, so it is left out. */
export function exitCostTotal(rows: { mint: string; quotedUsd: number; realisableUsd: number | null }[]): ExitCostTotal {
  let walletSaysUsd = 0;
  let cashOutUsd = 0;
  let leftOut = 0;
  let worstMint: string | null = null;
  let worstUsd = 0;
  for (const row of rows) {
    if (row.realisableUsd === null || !Number.isFinite(row.realisableUsd) || !Number.isFinite(row.quotedUsd)) {
      leftOut += 1;
      continue;
    }
    walletSaysUsd += row.quotedUsd;
    cashOutUsd += row.realisableUsd;
    const cost = row.quotedUsd - row.realisableUsd;
    if (cost > worstUsd) {
      worstUsd = cost;
      worstMint = row.mint;
    }
  }
  const exitCostUsd = walletSaysUsd - cashOutUsd;
  return { walletSaysUsd, cashOutUsd, exitCostUsd, exitCostBps: walletSaysUsd > 0 ? (10_000 * exitCostUsd) / walletSaysUsd : null, leftOut, worstMint };
}

/** The causes the Exit cost breakdown splits into. */
export type ExitCause = "impact" | "tax" | "noRoute" | "guards";

export type ExitCostBreakdown = {
  /** Lost to the price moving as the sale walks down the quote curve. Price impact and transfer tax add up to the Exit cost. */
  priceImpactUsd: number;
  /** Taken by a Token-2022 transfer fee. */
  transferTaxUsd: number;
  /** What the wallet says tokens with no pool or quote are worth. Nothing can be sold, so these are left out of the Exit cost. */
  noRouteUsd: number;
  /** Cash out of tokens a guard would hold right now. It can be sold once the guard clears. */
  heldByGuardsUsd: number;
  /** The tokens behind each cause, for filtering the list. */
  mints: Record<ExitCause, string[]>;
};

type BreakdownRow = {
  mint: string;
  quotedUsd: number;
  realisableUsd: number | null;
  transferTaxUsd?: number | null;
  heldBy?: string[];
};

/** Splits the Exit cost by cause. A token can sit under more than one cause, for example taxed and held. */
export function exitCostBreakdown(rows: BreakdownRow[]): ExitCostBreakdown {
  const out: ExitCostBreakdown = {
    priceImpactUsd: 0,
    transferTaxUsd: 0,
    noRouteUsd: 0,
    heldByGuardsUsd: 0,
    mints: { impact: [], tax: [], noRoute: [], guards: [] },
  };
  for (const row of rows) {
    if (!Number.isFinite(row.quotedUsd)) continue;
    if (row.realisableUsd === null || !Number.isFinite(row.realisableUsd)) {
      if (row.quotedUsd > 0) {
        out.noRouteUsd += row.quotedUsd;
        out.mints.noRoute.push(row.mint);
      }
      continue;
    }
    const tax = row.transferTaxUsd && row.transferTaxUsd > 0 ? row.transferTaxUsd : 0;
    const impact = row.quotedUsd - row.realisableUsd - tax;
    if (tax > 0) {
      out.transferTaxUsd += tax;
      out.mints.tax.push(row.mint);
    }
    // A quote above the wallet price counts too, so price impact plus transfer tax always equals the Exit cost.
    out.priceImpactUsd += impact;
    if (impact > 0) out.mints.impact.push(row.mint);
    if (row.heldBy && row.heldBy.length > 0) {
      out.heldByGuardsUsd += row.realisableUsd;
      out.mints.guards.push(row.mint);
    }
  }
  return out;
}

export type VolumeProfile = {
  hourlyUsd: number[];
  dailyUsd: number;
  busiestHours: number[];
};

/** Average USD volume for each UTC hour, from hourly candles. */
export function volumeProfile(candles: Candle[]): VolumeProfile {
  const sums = new Array<number>(24).fill(0);
  const samples = new Array<number>(24).fill(0);
  for (const c of candles) {
    const hour = new Date(c[0] * 1000).getUTCHours();
    sums[hour]! += c[5];
    samples[hour]! += 1;
  }
  const hourlyUsd = sums.map((s, h) => (samples[h] ? s / samples[h]! : 0));
  const busiestHours = [...hourlyUsd.keys()].sort((a, b) => hourlyUsd[b]! - hourlyUsd[a]! || a - b);
  return { hourlyUsd, dailyUsd: hourlyUsd.reduce((a, b) => a + b, 0), busiestHours };
}

export type DaysToExit = {
  days: number;
  dailyCapacityUsd: number;
  binding: "impact" | "participation" | "both";
};

/**
 * Days to sell `positionUsd` while every hour stays under both the impact cap
 * and a share of that hour's typical volume. Infinity when the pool is empty.
 */
export function daysToExit(
  positionUsd: number,
  hourlyVolumeUsd: number[],
  maxParticipationPct: number,
  impactCapUsd: number,
): DaysToExit {
  let impactHours = 0;
  let partHours = 0;
  const perHour = hourlyVolumeUsd.map((v) => {
    const part = (maxParticipationPct / 100) * v;
    if (impactCapUsd < part) impactHours++;
    else partHours++;
    return Math.max(0, Math.min(impactCapUsd, part));
  });
  const daily = perHour.reduce((a, b) => a + b, 0);
  const binding = impactHours === 0 ? "participation" : partHours === 0 ? "impact" : "both";
  if (!(daily > 0) || !(positionUsd > 0)) return { days: positionUsd > 0 ? Infinity : 0, dailyCapacityUsd: daily, binding };
  return { days: positionUsd / daily, dailyCapacityUsd: daily, binding };
}

/**
 * How the top holders' combined share moved. `netChange` is tokens in minus
 * tokens out over the window, so the earlier balance is amount minus netChange.
 * Pool and LP accounts are left out.
 */
export function holderRace(
  holders: Holder[],
  netChange: Record<string, number>,
  opts: { thresholdPp?: number; top?: number } = {},
): HolderRace | null {
  const thresholdPp = opts.thresholdPp ?? 2;
  const eligible = holders
    .filter((h) => !/\b(lp|pool|amm)\b/i.test(h.label ?? ""))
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
  return {
    shareNowPct,
    shareThenPct,
    deltaPp,
    sellers,
    considered: eligible.length,
    flagged: deltaPp <= -thresholdPp,
  };
}

/** Higher means harder to exit. Impact, days, and holders cutting their share. */
export function exitScore(args: { impactBps: number | null; daysToExit: number | null; holderDeltaPp: number | null }): number {
  const impact = args.impactBps ?? 10_000;
  const days = args.daysToExit !== null && Number.isFinite(args.daysToExit) ? Math.min(args.daysToExit, 30) : 30;
  const holder = args.holderDeltaPp !== null && args.holderDeltaPp < 0 ? -args.holderDeltaPp : 0;
  return impact / 100 + 2 * days + 3 * holder;
}
