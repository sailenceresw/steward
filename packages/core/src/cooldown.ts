import { formatValue } from "./format";

/** Scheduled sales wait this long after a StonkFun token graduates to its pool. */
export const LAUNCH_COOLDOWN_MINUTES = 20;

/**
 * Holds scheduled sales on a pool that graduated from the StonkFun bonding curve less than 20
 * minutes ago, when its price and depth are still settling. A fired stop-loss (a price stop or a
 * trailing stop) overrides it: getting out was the point.
 */
export function launchCooldown(o: { graduatedAt: string | null | undefined; now: string; stopLossFired: boolean }): { block: boolean; detail: string } {
  if (!o.graduatedAt) return { block: false, detail: "no StonkFun graduation on record" };
  const minutes = (Date.parse(o.now) - Date.parse(o.graduatedAt)) / 60_000;
  if (!Number.isFinite(minutes) || minutes >= LAUNCH_COOLDOWN_MINUTES) return { block: false, detail: `pool graduated ${formatValue(Math.floor(Math.max(0, minutes)), "count")} minutes ago` };
  const age = `the pool graduated from the StonkFun bonding curve ${formatValue(Math.floor(Math.max(0, minutes)), "count")} minutes ago, under the ${LAUNCH_COOLDOWN_MINUTES} minute cooldown`;
  if (o.stopLossFired) return { block: false, detail: `${age}; a stop-loss fired, so the sale goes ahead` };
  return { block: true, detail: `${age}; scheduled sales wait until it has traded for ${LAUNCH_COOLDOWN_MINUTES} minutes` };
}

/** Trigger kinds that count as a stop-loss for the cooldown override. */
export const STOP_LOSS_KINDS = new Set(["stop", "trailing"]);
