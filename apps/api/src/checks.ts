// The phone server plans and checks sales with @steward/core, the same code the website runs.
// This module maps between core's types and the response shapes the phone already reads.
import {
  defaultGuards,
  guardChain,
  medianHourlyVolume,
  planExit as corePlanExit,
  traderStats,
  volumeConcentration,
  type Candle,
  type GuardContext,
  type LiquidityHour,
  type Mandate as CoreMandate,
  type TraderTrade,
  type VolumeConcentration,
  type VolumeHour,
} from "@steward/core";
import type { GuardName, GuardOutcome, ImpactCurve, Mandate, Tranche } from "@steward-pocket/desk";

export type { LiquidityHour, VolumeHour };

/** Shown on the price check in judge mode, where Jupiter has no devnet and the probe is the CoinGecko price. */
export const PAPER_PRICE_NOTE = "Paper check: Jupiter has no devnet, so the probe is the CoinGecko price and the gap is 0. This is not a live Jupiter comparison.";

/** The phone's judge mode is core's paper mode. */
export function coreMandate(m: Mandate): CoreMandate {
  return { ...m, mode: m.mode === "live" ? "live" : "paper" };
}

export type PoolTrades = { trades: TraderTrade[]; complete: boolean };

/**
 * Inputs for core's volume concentration check, from data the server already fetched: the main
 * pool's last-hour volume, its hourly candles, and one page of the day's trades.
 */
export function volumeHour(input: { volumeH1Usd: number | null; candles: Candle[]; trades: PoolTrades | null; nowMs: number }): VolumeHour {
  const nowSec = Math.floor(input.nowMs / 1000);
  const base = { volumeH1Usd: input.volumeH1Usd, medianHourlyVolumeUsd: medianHourlyVolume(input.candles, nowSec) };
  if (!input.trades) return { ...base, traders: null, tradersMissing: "CoinGecko did not return this pool's trades" };
  if (!input.trades.trades.length) return { ...base, traders: null, tradersMissing: "no trades were returned" };
  return { ...base, traders: traderStats(input.trades.trades, nowSec, input.trades.complete) };
}

export type PhonePlan = {
  tranches: Tranche[];
  targetTokens: number;
  plannedTokens: number;
  shortfallTokens: number;
  deadline: string;
  volumeCheck: VolumeConcentration | null;
};

/**
 * Core's planner. When the volume concentration check flags, each hour's volume is capped at the
 * 24h median hour, as on the website. Each tranche keeps the phone's expected proceeds.
 */
export function planWithCore(input: {
  mandate: Mandate;
  positionTokens: number;
  priceUsd: number;
  impact: ImpactCurve;
  hourlyUsd: number[];
  now: string;
  poolAddress: string;
  volume: VolumeHour | null;
}): PhonePlan {
  const volumeCheck = input.volume ? volumeConcentration(input.volume) : null;
  const plan = corePlanExit({
    mandate: coreMandate(input.mandate),
    positionTokens: input.positionTokens,
    priceUsd: input.priceUsd,
    impact: input.impact,
    profile: { hourlyUsd: input.hourlyUsd, samples: [], dailyUsd: input.hourlyUsd.reduce((a, b) => a + b, 0), busiestHours: [] },
    now: input.now,
    poolAddress: input.poolAddress,
    volumeCapUsd: volumeCheck?.status === "flag" ? volumeCheck.capUsd : null,
  });
  return {
    tranches: plan.tranches.map((t) => ({ ...t, expectedOutUsd: input.impact.proceedsUsd(t.sizeTokens) })),
    targetTokens: plan.targetTokens,
    plannedTokens: plan.plannedTokens,
    shortfallTokens: plan.shortfallTokens,
    deadline: plan.deadline,
    volumeCheck,
  };
}

/** Runs written before core recorded no remove-event count. */
export function asCoreLiquidity(hour: LiquidityHour | { kind: "events"; addedUsd: number; removedUsd: number; depthNowUsd: number }): LiquidityHour {
  if (hour.kind === "events" && !("removeEvents" in hour)) return { ...hour, removeEvents: 0 };
  return hour as LiquidityHour;
}

const runChain = guardChain(defaultGuards);

/**
 * Core's eight checks, in core's order, mapped to the outcome the phone reads. A check that could not
 * run keeps `unavailable: true`; it is not a pass. In judge mode the price check says it is a paper check.
 */
export function runChecks(ctx: GuardContext, paperPriceGap: boolean): GuardOutcome {
  const { result, trail } = runChain(ctx);
  const mapped = trail.map((entry) => ({
    guard: entry.guard as GuardName,
    pass: entry.pass,
    detail: paperPriceGap && entry.guard === "priceGap" && entry.pass ? PAPER_PRICE_NOTE : entry.detail,
    ...(entry.unavailable ? { unavailable: true } : {}),
  }));
  if (result.pass) return { pass: true, trail: mapped };
  return { pass: false, guard: result.guard as GuardName, reason: result.reason, action: result.action ?? "block", trail: mapped };
}
