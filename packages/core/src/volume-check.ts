import type { GroundedNote } from "./backtest";
import { formatValue } from "./format";
import { derive } from "./provenance";
import type { Candle, Sourced } from "./types";

/** Last-hour volume over this multiple of the 24h median hour is a spike. */
export const VOLUME_SPIKE_X = 3;
/** A spike is concentrated when unique traders stay under this multiple of their 24h median hour. */
export const TRADER_SPIKE_X = 1.2;
/** A median needs at least this many hours of data. */
export const MIN_MEDIAN_HOURS = 6;

const HOUR = 3600;

/** One pool trade, reduced to what the check needs. `ts` is unix seconds. */
export type TraderTrade = { ts: number; trader: string };

export type TraderStats = {
  /** Distinct trader addresses in the last 60 minutes. */
  h1Traders: number;
  /** Trades seen in the last 60 minutes. */
  h1Trades: number;
  /** False when the trades returned do not reach back a full hour; the count is then "from the last N trades". */
  h1Complete: boolean;
  /** Median distinct traders per hour over the hours the trades fully cover. Null with fewer than MIN_MEDIAN_HOURS. */
  medianHourlyTraders: number | null;
  coveredHours: number;
  /** Trades the counts were built from. */
  trades: number;
};

export type VolumeHour = {
  /** Main pool volume over the last 60 minutes. */
  volumeH1Usd: number | null;
  /** Median hourly volume of the main pool's last 24 full hourly candles. */
  medianHourlyVolumeUsd: number | null;
  traders: TraderStats | null;
  /** Why trader data is missing, when it is. */
  tradersMissing?: string;
};

export type VolumeConcentration = {
  status: "flag" | "clear" | "unavailable";
  volumeRatio: number | null;
  traderRatio: number | null;
  /** The volume budget cap when flagged: the 24h median hourly volume. */
  capUsd: number | null;
  /** Why an unavailable check could not run. */
  missing?: "volume" | "trades" | "coverage" | "quiet";
  detail: string;
};

export function median(xs: number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * Unique traders in the last hour and their median per hour over the last 24, from one list of
 * trades. `complete` says whether the trades reach back the full 24 hours; when they do not, only
 * the hours after the oldest trade returned count, and the last hour may be partial.
 */
export function traderStats(trades: TraderTrade[], nowSec: number, complete: boolean): TraderStats {
  const dayStart = nowSec - 24 * HOUR;
  const inDay = trades.filter((t) => t.trader && t.ts > dayStart && t.ts <= nowSec);
  const oldest = inDay.reduce((m, t) => Math.min(m, t.ts), nowSec);
  const coveredFrom = complete ? dayStart : oldest;
  const buckets = Array.from({ length: 24 }, () => new Set<string>());
  let h1Trades = 0;
  for (const t of inDay) {
    const k = Math.min(23, Math.floor((nowSec - t.ts) / HOUR));
    buckets[k].add(t.trader);
    if (k === 0) h1Trades++;
  }
  const covered = buckets.map((b, k) => ({ n: b.size, full: nowSec - (k + 1) * HOUR >= coveredFrom })).filter((h) => h.full);
  return {
    h1Traders: buckets[0].size,
    h1Trades,
    h1Complete: complete || nowSec - HOUR >= coveredFrom,
    medianHourlyTraders: covered.length >= MIN_MEDIAN_HOURS ? median(covered.map((h) => h.n)) : null,
    coveredHours: covered.length,
    trades: inDay.length,
  };
}

/** Median volume of the last 24 full hourly candles before `nowSec`. Null with fewer than MIN_MEDIAN_HOURS. */
export function medianHourlyVolume(candles: Candle[], nowSec: number): number | null {
  const full = candles.filter((c) => c[0] + HOUR <= nowSec).sort((a, b) => a[0] - b[0]).slice(-24);
  return full.length >= MIN_MEDIAN_HOURS ? median(full.map((c) => c[5])) : null;
}

const x = (r: number) => `${r.toFixed(1)}x`;

/**
 * Flags last-hour volume that rose well above its usual level without a matching rise in the number
 * of wallets trading. That pattern can come from a few wallets trading back and forth, but it is
 * not proof of it, so the wording only says the volume looks concentrated.
 */
export function volumeConcentration(v: VolumeHour): VolumeConcentration {
  const unavailable = (missing: NonNullable<VolumeConcentration["missing"]>, why: string): VolumeConcentration => ({
    status: "unavailable",
    volumeRatio: null,
    traderRatio: null,
    capUsd: null,
    missing,
    detail: `volume concentration check unavailable: ${why}; the volume share limit still applies to last hour volume`,
  });
  if (v.volumeH1Usd === null || !v.medianHourlyVolumeUsd || v.medianHourlyVolumeUsd <= 0) return unavailable("volume", "no 24h median hourly volume for the main pool");
  if (!v.traders) return unavailable("trades", v.tradersMissing ?? "no unique-trader data");
  if (v.traders.medianHourlyTraders === null) {
    const hours = `${v.traders.coveredHours} full hour${v.traders.coveredHours === 1 ? "" : "s"}`;
    return unavailable("coverage", `the ${v.traders.trades} trades read cover ${hours}, fewer than the ${MIN_MEDIAN_HOURS} needed for a median of unique traders`);
  }
  if (v.traders.medianHourlyTraders === 0) return unavailable("quiet", "the median hour of the last day had no trades");
  const volumeRatio = v.volumeH1Usd / v.medianHourlyVolumeUsd;
  const traderRatio = v.traders.h1Traders / v.traders.medianHourlyTraders;
  const tradersNote = v.traders.h1Complete ? "" : ` (from the last ${v.traders.h1Trades} trades)`;
  const ratios = `last hour volume is ${x(volumeRatio)} the 24h median hour and unique traders${tradersNote} are ${x(traderRatio)} the median hour`;
  if (volumeRatio > VOLUME_SPIKE_X && traderRatio < TRADER_SPIKE_X) {
    return {
      status: "flag",
      volumeRatio,
      traderRatio,
      capUsd: v.medianHourlyVolumeUsd,
      detail: `volume looks concentrated in few wallets: ${ratios}, so the volume budget is capped at the 24h median hourly volume ${formatValue(v.medianHourlyVolumeUsd, "usd")}`,
    };
  }
  return { status: "clear", volumeRatio, traderRatio, capUsd: null, detail: ratios };
}

/** The volume a tranche's share is measured against: last hour volume, capped when the check flags. */
export function volumeBudgetUsd(lastHourVolumeUsd: number, check: VolumeConcentration | null | undefined): number {
  return check?.status === "flag" && check.capUsd !== null ? Math.min(lastHourVolumeUsd, check.capUsd) : lastHourVolumeUsd;
}

const SKIPPED: Record<NonNullable<VolumeConcentration["missing"]>, string> = {
  volume: "Coingecko has no recent hourly volume history for this pool",
  trades: "Coingecko did not return this pool's trades",
  coverage: "this pool trades too often to read a full day of trades within the page limit",
  quiet: "at least half the hours of the last day had no trades in this pool",
};

/** What a plan records about the volume concentration check. `note` is null when the check was clear. */
export type PlanVolumeCheck = { status: VolumeConcentration["status"]; capUsd: number | null; note: GroundedNote | null };

/**
 * The plan page's line about the check, grounded: every figure is a {{v:id}} reference to a value
 * derived from the Coingecko inputs. Nothing to say when the check was clear.
 */
export function planVolumeCheck(c: VolumeConcentration, inputs: Array<Sourced<unknown> | null | undefined>, at: string, key: string): PlanVolumeCheck {
  if (c.status === "clear") return { status: "clear", capUsd: null, note: null };
  if (c.status === "unavailable") {
    return {
      status: "unavailable",
      capUsd: null,
      note: { text: `Volume concentration check skipped: ${SKIPPED[c.missing ?? "trades"]}. The volume share limit still applies.`, values: [] },
    };
  }
  const vr = derive("volumeCheck.volumeRatio", c.volumeRatio, inputs, at, { unit: "ratio", label: "Last hour volume over the median hour", key });
  const tr = derive("volumeCheck.traderRatio", c.traderRatio, inputs, at, { unit: "ratio", label: "Last hour unique traders over the median hour", key });
  const cap = derive("volumeCheck.capUsd", c.capUsd, inputs, at, { unit: "usd", label: "Median hourly volume, last day", key });
  return {
    status: "flag",
    capUsd: c.capUsd,
    note: {
      text: `Volume looks concentrated in few wallets: last hour volume is {{v:${vr.id}}} times the day's median hour, while unique traders are {{v:${tr.id}}} times theirs. Each hour of this plan is capped at the median hourly volume, {{v:${cap.id}}}.`,
      values: [vr, tr, cap],
    },
  };
}
