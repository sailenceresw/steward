import { formatValue } from "./format";

/** More net removal than this share of pool depth in one hour blocks the sale. */
export const LP_PULL_LIMIT_PCT = 15;
/** Two reserve snapshots count as an hour apart when they are this many minutes apart. */
export const SNAPSHOT_MINUTES = { min: 45, max: 75 } as const;

/**
 * What the last hour of liquidity looked like, from the best source available:
 * - events: Coingecko liquidity events for the pool in the last hour;
 * - snapshots: the pool reserve and token price at the last tick and now (an estimate);
 * - unavailable: neither, with the reason.
 */
export type LiquidityHour =
  | { kind: "events"; addedUsd: number; removedUsd: number; removeEvents: number; depthNowUsd: number }
  | { kind: "snapshots"; reserveBeforeUsd: number; priceBeforeUsd: number; reserveNowUsd: number; priceNowUsd: number; minutesApart: number }
  | { kind: "unavailable"; reason: string };

export type LpPullCheck = {
  status: "pass" | "block" | "unavailable";
  /** Net share of the pool's depth an hour ago that was removed, in percent. Null when unavailable. */
  removedPct: number | null;
  estimate: boolean;
  detail: string;
};

/**
 * LP pull alarm. Only net removal counts: adds in the same hour offset removes, so normal LP
 * rebalancing does not trip it. With events, the share is net removal over the depth an hour ago
 * (depth now plus what was removed net). With snapshots, liquidity is measured as reserve divided by
 * the square root of the token price, which a price move alone does not change in a constant-product
 * pool, so the figure is an estimate.
 */
export function lpPullCheck(h: LiquidityHour, limitPct = LP_PULL_LIMIT_PCT): LpPullCheck {
  if (h.kind === "unavailable") return { status: "unavailable", removedPct: null, estimate: false, detail: `check unavailable: ${h.reason}` };
  if (h.kind === "events") {
    const net = h.removedUsd - h.addedUsd;
    const before = h.depthNowUsd + Math.max(0, net);
    if (!(before > 0)) return { status: "unavailable", removedPct: null, estimate: false, detail: "check unavailable: no pool depth to compare against" };
    const pct = (100 * Math.max(0, net)) / before;
    const where = `${h.removeEvents} remove event${h.removeEvents === 1 ? "" : "s"}, net of adds, from Coingecko liquidity events`;
    return pct > limitPct
      ? { status: "block", removedPct: pct, estimate: false, detail: `LP pull: ${formatValue(pct, "pct")} of pool depth was removed in the last hour (${where}), limit ${formatValue(limitPct, "pct")}` }
      : { status: "pass", removedPct: pct, estimate: false, detail: `${formatValue(pct, "pct")} of pool depth removed in the last hour (${where})` };
  }
  if (h.minutesApart < SNAPSHOT_MINUTES.min || h.minutesApart > SNAPSHOT_MINUTES.max)
    return { status: "unavailable", removedPct: null, estimate: true, detail: `check unavailable: the last pool snapshot is ${Math.round(h.minutesApart)} minutes old, not about an hour` };
  if (!(h.reserveBeforeUsd > 0 && h.priceBeforeUsd > 0 && h.reserveNowUsd >= 0 && h.priceNowUsd > 0))
    return { status: "unavailable", removedPct: null, estimate: true, detail: "check unavailable: pool reserve or price missing" };
  const before = h.reserveBeforeUsd / Math.sqrt(h.priceBeforeUsd);
  const now = h.reserveNowUsd / Math.sqrt(h.priceNowUsd);
  const pct = Math.max(0, (100 * (before - now)) / before);
  const where = `estimate from the Coingecko pool reserve ${Math.round(h.minutesApart)} minutes apart, adjusted for the price move`;
  return pct > limitPct
    ? { status: "block", removedPct: pct, estimate: true, detail: `LP pull: about ${formatValue(pct, "pct")} of pool depth left in the last hour (${where}), limit ${formatValue(limitPct, "pct")}` }
    : { status: "pass", removedPct: pct, estimate: true, detail: `about ${formatValue(pct, "pct")} of pool depth left in the last hour (${where})` };
}
