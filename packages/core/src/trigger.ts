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
};

/**
 * Decides whether an armed exit starts. A price trigger needs both sources under the level, so a
 * stale chart or one odd quote cannot start a sale on its own. A missing source never fires it.
 */
export function triggerDecision(t: ExitTrigger, o: TriggerObservation): { fire: boolean; reason: string } {
  const level = t.priceBelowUsd;
  if (level) {
    const m = o.marketPriceUsd;
    const p = o.probePriceUsd;
    if (m !== null && p !== null && m < level && p < level) {
      return { fire: true, reason: `price fell under ${formatValue(level, "price")}: pool ${formatValue(m, "price")}, Jupiter ${formatValue(p, "price")}` };
    }
  }
  if (t.onHolderAlarm && o.holderFlagged) {
    return { fire: true, reason: `top holders cut their share by ${formatValue(Math.abs(o.holderDeltaPp ?? 0), "pp").replace("+", "")} in seven days` };
  }
  const parts: string[] = [];
  if (level) {
    if (o.marketPriceUsd === null || o.probePriceUsd === null) parts.push("price could not be read from both sources");
    else parts.push(`pool ${formatValue(o.marketPriceUsd, "price")} and Jupiter ${formatValue(o.probePriceUsd, "price")} against a trigger of ${formatValue(level, "price")}`);
  }
  if (t.onHolderAlarm) parts.push(o.holderFlagged === null ? "holders could not be checked" : "top holders are not selling past the alarm line");
  return { fire: false, reason: parts.join("; ") };
}

/** Plain description of a trigger, for rule text and the run page. */
export function describeTrigger(t: ExitTrigger): string {
  const c: string[] = [];
  if (t.priceBelowUsd) c.push(`the price falls under ${formatValue(t.priceBelowUsd, "price")}`);
  if (t.onHolderAlarm) c.push("the top holders start selling");
  return `when ${c.join(" or ")}`;
}
