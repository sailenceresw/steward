import type { WalletTrade } from "./execution";
import { formatValue } from "./format";
import type { ExitTrigger } from "./types";

/** Creator sales under this many dollars since arming do not start an exit, so dust and test swaps are ignored. */
export const DEV_SELL_MIN_USD = 100;

export type DevSale = { wallet: string; usd: number; tokens: number; trades: number; lastTx: string | null };

/** What the creator wallet sold of this token in a set of its trades: sells only, newest transaction kept as evidence. */
export function devSales(trades: WalletTrade[], mint: string, wallet: string): DevSale {
  const sells = trades.filter((t) => t.fromMint === mint && t.fromAmount > 0).sort((a, b) => b.ts - a.ts);
  return {
    wallet,
    usd: sells.reduce((s, t) => s + (Number.isFinite(t.volumeUsd) ? t.volumeUsd : 0), 0),
    tokens: sells.reduce((s, t) => s + t.fromAmount, 0),
    trades: sells.length,
    lastTx: sells[0]?.txHash ?? null,
  };
}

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
  /** What the creator wallet sold since arming. Null when it could not be checked or no creator is known. */
  devSale?: DevSale | null;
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
export type TriggerKind = "stop" | "take_profit" | "trailing" | "holders" | "dev";

export function triggerDecision(t: ExitTrigger, o: TriggerObservation): { fire: boolean; reason: string; kind?: TriggerKind } {
  const m = o.marketPriceUsd;
  const p = o.probePriceUsd;
  const both = m !== null && p !== null;
  const prices = both ? `pool ${formatValue(m, "price")}, Jupiter ${formatValue(p, "price")}` : "";
  if (t.priceBelowUsd && both && m < t.priceBelowUsd && p < t.priceBelowUsd) {
    return { fire: true, kind: "stop", reason: `price fell under ${formatValue(t.priceBelowUsd, "price")}: ${prices}` };
  }
  if (t.priceAboveUsd && both && m > t.priceAboveUsd && p > t.priceAboveUsd) {
    return { fire: true, kind: "take_profit", reason: `price rose above the take-profit level of ${formatValue(t.priceAboveUsd, "price")}: ${prices}` };
  }
  const peak = o.peakUsd ?? null;
  const trail = t.trailingPct && peak ? trailLevel(peak, t.trailingPct) : null;
  if (trail !== null && both && m <= trail && p <= trail) {
    return { fire: true, kind: "trailing", reason: `price fell ${t.trailingPct}% from its high of ${formatValue(peak!, "price")} to under ${formatValue(trail, "price")}: ${prices}` };
  }
  if (t.onHolderAlarm && o.holderFlagged) {
    return { fire: true, kind: "holders", reason: `top holders cut their share by ${formatValue(Math.abs(o.holderDeltaPp ?? 0), "pp").replace("+", "")} in seven days` };
  }
  const dev = o.devSale ?? null;
  if (t.onDevSell && dev && dev.usd >= DEV_SELL_MIN_USD) {
    const w = `${dev.wallet.slice(0, 4)}…${dev.wallet.slice(-4)}`;
    return {
      fire: true,
      kind: "dev",
      reason: `the creator wallet ${w} sold ${formatValue(dev.usd, "usd")} of it in ${dev.trades} ${dev.trades === 1 ? "swap" : "swaps"} since the run was armed${dev.lastTx ? `, latest ${dev.lastTx.slice(0, 8)}…` : ""}`,
    };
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
  if (t.onDevSell)
    parts.push(
      !dev
        ? "the creator wallet could not be checked"
        : dev.usd > 0
          ? `the creator wallet sold ${formatValue(dev.usd, "usd")} since arming, under the ${formatValue(DEV_SELL_MIN_USD, "usd")} line`
          : "the creator wallet has not sold since arming",
    );
  return { fire: false, reason: parts.join("; ") };
}

/** Plain description of a trigger, for rule text and the run page. */
export function describeTrigger(t: ExitTrigger): string {
  const c: string[] = [];
  if (t.priceAboveUsd) c.push(`the price rises above ${formatValue(t.priceAboveUsd, "price")}`);
  if (t.priceBelowUsd) c.push(`the price falls under ${formatValue(t.priceBelowUsd, "price")}`);
  if (t.trailingPct) c.push(`the price falls ${t.trailingPct}% from its high`);
  if (t.onHolderAlarm) c.push("the top holders start selling");
  if (t.onDevSell) c.push("the token's creator sells");
  return `when ${c.join(" or ")}`;
}
