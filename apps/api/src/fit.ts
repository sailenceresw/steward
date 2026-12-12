// A sale that is too big for a quiet hour can be signed in part. This works out the part, and where the rest goes.
import { participationRoomUsd, type GuardContext } from "@steward/core";
import type { GuardOutcome } from "@steward-pocket/desk";
import type { RunRecord, TrancheState } from "./store";

const HOUR = 3_600_000;
/** Offered a little under the limit, so a small move between the offer and the tap does not refuse it. */
const MARGIN = 0.97;
/** Under this a sale is not worth its network fee. */
export const MIN_USD = 1;
/** Once most of the hour's share is sold, the crumbs are not offered as another sale. */
const MIN_SHARE_OF_ROOM = 0.1;

export type Fit = { sizeTokens: number; usd: number; plannedTokens: number };

/** USD this exit already sold in the last hour. A smaller sale counts it, so the limit cannot be beaten by signing twice. */
export function soldLastHourUsd(run: RunRecord, nowMs: number): number {
  return (run.events ?? [])
    .filter((e) => e.type === "fill_recorded" && nowMs - Date.parse(e.created_at) < HOUR)
    .reduce((total, e) => total + (Number(e.payload?.usdReceived) || 0), 0);
}

/**
 * The largest part of a sale that passes every check now, or null: when the whole sale passes, when something
 * other than the hour's volume stops it, or when too little is left to be worth a signature.
 */
export function partThatFits(
  run: RunRecord,
  tranche: TrancheState,
  nowMs: number,
  contextFor: (t: TrancheState) => GuardContext,
  check: (ctx: GuardContext) => GuardOutcome,
): Fit | null {
  const whole = check(contextFor(tranche));
  if (whole.pass || whole.guard !== "participationCap") return null;
  const price = run.row.priceUsd;
  const room = participationRoomUsd(contextFor(tranche));
  if (room === null || !(price > 0)) return null;
  const usd = (room - soldLastHourUsd(run, nowMs)) * MARGIN;
  const unit = 10 ** Math.min(run.decimals, 6);
  const sizeTokens = Math.floor((usd / price) * unit) / unit;
  if (!(usd >= Math.max(MIN_USD, room * MIN_SHARE_OF_ROOM)) || !(sizeTokens > 0) || sizeTokens >= tranche.sizeTokens) return null;
  const part = { ...tranche, sizeTokens };
  return check(contextFor(part)).pass ? { sizeTokens, usd: sizeTokens * price, plannedTokens: tranche.sizeTokens } : null;
}

/**
 * When the rest of a part-signed sale can go: a full hour after this one, so it gets a new hour's volume, and
 * clear of the other sales that wait. Planned sales sit an hour apart, so half an hour keeps a free hour usable
 * when this one was signed a few minutes late. Null when that is past the deadline.
 */
export function slotForRest(run: RunRecord, index: number, nowMs: number): string | null {
  const others = run.tranches.filter((t) => t.index !== index && t.status === "pending").map((t) => Math.max(Date.parse(t.at), nowMs));
  const free = [nowMs, ...others]
    .map((t) => t + HOUR)
    .sort((a, b) => a - b)
    .find((at) => others.every((o) => Math.abs(o - at) >= HOUR / 2));
  return free !== undefined && free < Date.parse(run.deadline) ? new Date(free).toISOString() : null;
}
