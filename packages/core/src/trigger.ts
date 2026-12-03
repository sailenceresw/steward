import { formatValue } from "./format";
import type { ExitTrigger } from "./types";

export type TriggerObservation = {
  /** Coingecko pool price for the token. */
  marketPriceUsd: number | null;
  /** Price from a small Jupiter quote. */
  probePriceUsd: number | null;
  /** Holder race result, or null when it could not be checked. */
  holderFlagged: boolean | null;
  holderDeltaPp: number | null;
  /** Highest price since the run was armed, for a trailing stop. Null when unknown. */
  peakUsd?: number | null;
};

/** True when the trigger watches the price, so each check needs a pool price and a Jupiter quote. */
export function watchesPrice(t: ExitTrigger): boolean {
  return !!(t.priceBelowUsd || t.priceAboveUsd || t.trailingPct);
}

/**
 * The high watermark for a trailing stop: the largest of the previous high, the price when the run
 * was armed, the hourly candle closes since then, and the price seen now. Closes rather than highs,
 * so one wick does not drag the stop up. Non-positive and missing values are ignored.
 */
export function trailPeak(prevPeakUsd: number | null, armPriceUsd: number | null, closesUsd: number[], nowUsd: number | null): number | null {
  const all = [prevPeakUsd, armPriceUsd, nowUsd, ...closesUsd].filter((v): v is number => typeof v === "number" && Number.isFinite(v) && v > 0);
  return all.length ? Math.max(...all) : null;
}

/** Price at which a trailing stop fires, given the high so far. */
export function trailLevel(peakUsd: number, trailingPct: number): number {
  return peakUsd * (1 - trailingPct / 100);
}

/**
 * Decides whether an armed exit starts. A price condition needs both sources past the level, so a
 * stale chart or one odd quote cannot start a sale on its own. A missing source never fires it.
 */
export function triggerDecision(t: ExitTrigger, o: TriggerObservation): { fire: boolean; reason: string } {
  const m = o.marketPriceUsd;
  const p = o.probePriceUsd;
  const both = m !== null && p !== null;
  const prices = both ? `pool ${formatValue(m, "price")}, Jupiter ${formatValue(p, "price")}` : "";
  if (t.priceBelowUsd && both && m < t.priceBelowUsd && p < t.priceBelowUsd) {
    return { fire: true, reason: `price fell under ${formatValue(t.priceBelowUsd, "price")}: ${prices}` };
  }
  if (t.priceAboveUsd && both && m > t.priceAboveUsd && p > t.priceAboveUsd) {
    return { fire: true, reason: `price rose above the take-profit level of ${formatValue(t.priceAboveUsd, "price")}: ${prices}` };
  }
  const peak = o.peakUsd ?? null;
  const trail = t.trailingPct && peak ? trailLevel(peak, t.trailingPct) : null;
  if (trail !== null && both && m <= trail && p <= trail) {
    return { fire: true, reason: `price fell ${t.trailingPct}% from its high of ${formatValue(peak!, "price")} to under ${formatValue(trail, "price")}: ${prices}` };
  }
  if (t.onHolderAlarm && o.holderFlagged) {
    return { fire: true, reason: `top holders cut their share by ${formatValue(Math.abs(o.holderDeltaPp ?? 0), "pp").replace("+", "")} in seven days` };
  }
  const parts: string[] = [];
  if (watchesPrice(t)) {
    if (!both) parts.push("price could not be read from both sources");
    else {
      const levels: string[] = [];
      if (t.priceBelowUsd) levels.push(`a stop at ${formatValue(t.priceBelowUsd, "price")}`);
      if (t.priceAboveUsd) levels.push(`a take-profit at ${formatValue(t.priceAboveUsd, "price")}`);
      if (trail !== null) levels.push(`a trailing stop at ${formatValue(trail, "price")} (${t.trailingPct}% under the high of ${formatValue(peak!, "price")})`);
      else if (t.trailingPct) levels.push(`a ${t.trailingPct}% trailing stop with no high known yet`);
      parts.push(`${prices} against ${levels.join(" and ")}`);
    }
  }
  if (t.onHolderAlarm) parts.push(o.holderFlagged === null ? "holders could not be checked" : "top holders are not selling past the alarm line");
  return { fire: false, reason: parts.join("; ") };
}

/** Plain description of a trigger, for rule text and the run page. */
export function describeTrigger(t: ExitTrigger): string {
  const c: string[] = [];
  if (t.priceAboveUsd) c.push(`the price rises above ${formatValue(t.priceAboveUsd, "price")}`);
  if (t.priceBelowUsd) c.push(`the price falls under ${formatValue(t.priceBelowUsd, "price")}`);
  if (t.trailingPct) c.push(`the price falls ${t.trailingPct}% from its high`);
  if (t.onHolderAlarm) c.push("the top holders start selling");
  return `when ${c.join(" or ")}`;
}
