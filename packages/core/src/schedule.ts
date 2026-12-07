import type { RunState } from "./events";
import type { Tranche } from "./types";

/**
 * Schedule obfuscation. Each tranche moves 7 to 12 minutes earlier or later and its size varies by
 * up to 10%, so someone watching a run cannot predict when the next sale lands or how big it is.
 * It does not stop sandwich attacks: a sandwich reacts to a transaction once it is sent, whatever
 * the time. The fresh-quote impact guard, the slippage ceiling and small tranches cover that.
 *
 * Seeds come in as arguments. The engine computes them as HMAC(STEWARD_SCHEDULE_SECRET,
 * `${runId}:${trancheIndex}`), so they cannot be worked out from the run id.
 */
export const SCHEDULE_OFFSET_MINUTES = { min: 7, max: 12 } as const;
export const SCHEDULE_SIZE_VARIATION = 0.1;
/**
 * How often the scheduler ticks runs (Supabase cron, migration 0008). A tranche sells at the first
 * tick at or after its time, so a moved time only means something when ticks come this often.
 */
export const TICK_INTERVAL_MS = 5 * 60_000;
/**
 * A tranche is only moved later when its new time is at least this far before the deadline: more
 * than one tick of the old hourly schedule, so a later move can never push the last sale past the
 * last tick before the deadline. Moving earlier is always allowed.
 */
export const DEADLINE_MARGIN_MS = 65 * 60_000;

/** Jupiter slippage above this is refused, whatever the quote suggests. */
export const SLIPPAGE_CEILING_BPS = 100;
/** Used when a fresh quote carries no slippage estimate. */
export const DEFAULT_SLIPPAGE_BPS = 50;

const MINUTE = 60_000;
const HOUR = 3_600_000;

/** A number in [0, 1) from four bytes of a seed. */
function unit(seed: Uint8Array, at: number): number {
  if (seed.length < at + 4) throw new Error("schedule seed is too short");
  return (((seed[at] << 24) | (seed[at + 1] << 16) | (seed[at + 2] << 8) | seed[at + 3]) >>> 0) / 2 ** 32;
}

export type ScheduleInput = {
  tranches: Tranche[];
  /** One seed per tranche, in index order, at least 9 bytes each. */
  seeds: Uint8Array[];
  nowMs: number;
  deadlineMs: number;
  /** The most a tranche at this time may sell: impact cap and volume share ceiling. */
  capTokensAt: (ms: number) => number;
  /** Expected impact for a size, to refresh each tranche's estimate. */
  impactAt?: (tokens: number) => number;
};

/** Minutes this tranche moves: between 7 and 12, earlier or later, from its seed. */
export function scheduleOffsetMinutes(seed: Uint8Array): number {
  const size = SCHEDULE_OFFSET_MINUTES.min + unit(seed, 0) * (SCHEDULE_OFFSET_MINUTES.max - SCHEDULE_OFFSET_MINUTES.min);
  return seed[8] & 1 ? size : -size;
}

/**
 * Moves and resizes the tranches. Times stay between now and the deadline. Sizes vary by up to 10%,
 * then are rescaled so they add up to the planned total, and no tranche goes over the cap for its
 * old or new time; any excess goes to tranches with room. If the caps cannot hold the total, the
 * plan is kept as it was, times and sizes, since the plan already fit them.
 */
export function obfuscateSchedule(input: ScheduleInput): Tranche[] {
  const { tranches, seeds, nowMs, deadlineMs, capTokensAt } = input;
  if (seeds.length < tranches.length) throw new Error("one schedule seed per tranche is needed");
  const lateLimit = deadlineMs - DEADLINE_MARGIN_MS;
  const times = tranches.map((t, i) => {
    const planned = Date.parse(t.at);
    const moved = planned + scheduleOffsetMinutes(seeds[i]) * MINUTE;
    // Too close to the deadline to move later: keep the planned time.
    if (moved > planned && moved > lateLimit) return Math.max(nowMs, planned);
    return Math.max(nowMs, moved);
  });
  const total = tranches.reduce((a, t) => a + t.sizeTokens, 0);
  const caps = tranches.map((t, i) => Math.min(capTokensAt(Date.parse(t.at)), capTokensAt(times[i])));
  const weights = tranches.map((t, i) => t.sizeTokens * (1 + (2 * unit(seeds[i], 4) - 1) * SCHEDULE_SIZE_VARIATION));
  const sizes = fitToCaps(weights, caps, total);
  // A moved tranche at its planned size could go over its new hour's cap, so keep the plan whole.
  if (!sizes) return tranches.map((t) => ({ ...t }));
  return tranches.map((t, i) => ({
    ...t,
    at: new Date(times[i]).toISOString(),
    sizeTokens: sizes[i],
    expectedImpactBps: input.impactAt ? input.impactAt(sizes[i]) : t.expectedImpactBps,
  }));
}

/** Shares `total` in proportion to `weights` without going over `caps`. Null when the caps hold less than the total. */
function fitToCaps(weights: number[], caps: number[], total: number): number[] | null {
  const n = weights.length;
  if (n === 0) return [];
  if (caps.reduce((a, c) => a + c, 0) < total * (1 - 1e-12)) return null;
  const sizes = new Array<number>(n).fill(0);
  const fixed = new Array<boolean>(n).fill(false);
  for (let round = 0; round <= n; round++) {
    const left = total - sizes.reduce((a, s, i) => a + (fixed[i] ? s : 0), 0);
    const open = [...Array(n).keys()].filter((i) => !fixed[i]);
    const w = open.reduce((a, i) => a + weights[i], 0);
    for (const i of open) sizes[i] = w > 0 ? (left * weights[i]) / w : left / open.length;
    const over = open.filter((i) => sizes[i] > caps[i]);
    if (over.length === 0) {
      // Put any floating-point residue on the last open tranche so the sum is exact.
      const last = open[open.length - 1];
      if (last !== undefined) sizes[last] = Math.max(0, total - sizes.reduce((a, s, i) => a + (i === last ? 0 : s), 0));
      return sizes;
    }
    for (const i of over) {
      sizes[i] = caps[i];
      fixed[i] = true;
    }
  }
  return null;
}

/** The slippage to ask Jupiter for: the fresh quote's own estimate, refused above the ceiling. */
export function slippageFor(quoteSlippageBps: number | null | undefined, ceilingBps = SLIPPAGE_CEILING_BPS): { ok: true; bps: number; detail: string } | { ok: false; bps: number; detail: string } {
  const fromQuote = typeof quoteSlippageBps === "number" && Number.isFinite(quoteSlippageBps) && quoteSlippageBps >= 0;
  const bps = Math.ceil(fromQuote ? quoteSlippageBps : DEFAULT_SLIPPAGE_BPS);
  if (bps > ceilingBps) {
    return { ok: false, bps, detail: `Jupiter's slippage estimate for this sale is ${bps} bps, over the ${ceilingBps} bps ceiling` };
  }
  return { ok: true, bps, detail: fromQuote ? `slippage ${bps} bps from the fresh Jupiter quote, ceiling ${ceilingBps} bps` : `slippage ${bps} bps (the quote gave no estimate), ceiling ${ceilingBps} bps` };
}

/** Rounds a time to the nearest hour: the planned slot a moved tranche came from. */
export function roundToHour(iso: string): string {
  return new Date(Math.round(Date.parse(iso) / HOUR) * HOUR).toISOString();
}

/**
 * The run as anyone with its link sees it: open tranches still to come show their planned hour, not
 * the moved time, and an even share of what is left to sell, not their varied sizes. Past sales and
 * the owner's own view are unchanged.
 */
export function publicRunState<S extends RunState>(s: S, now: string): S {
  const nowMs = Date.parse(now);
  const hide = (t: { at: string }) => Date.parse(t.at) > nowMs;
  const hidden = s.tranches.filter((t) => (t.status === "pending" || t.status === "blocked") && hide(t));
  const open = new Set(hidden.map((t) => t.index));
  const share = hidden.length ? hidden.reduce((a, t) => a + t.sizeTokens, 0) / hidden.length : 0;
  const planHidden = s.plan ? s.plan.tranches.filter(hide) : [];
  const planShare = planHidden.length ? planHidden.reduce((a, t) => a + t.sizeTokens, 0) / planHidden.length : 0;
  return {
    ...s,
    tranches: s.tranches.map((t) => (open.has(t.index) ? { ...t, at: roundToHour(t.at), sizeTokens: share, plannedTokens: share } : t)),
    plan: s.plan ? { ...s.plan, tranches: s.plan.tranches.map((t) => (hide(t) ? { ...t, at: roundToHour(t.at), sizeTokens: planShare } : t)) } : s.plan,
  };
}

/**
 * When the next sale lands, as a window. `at` may be a rounded planned hour, so the real time can be
 * up to 12 minutes either side; "within the next hour" is only said when that still holds.
 */
export function saleWindow(at: string, now: string): string {
  const ms = Date.parse(at) - Date.parse(now);
  if (ms <= 0) return "due now";
  if (ms <= HOUR - SCHEDULE_OFFSET_MINUTES.max * MINUTE) return "within the next hour";
  const hours = Math.max(1, Math.round(ms / HOUR));
  return `in about ${hours} hour${hours === 1 ? "" : "s"}`;
}
