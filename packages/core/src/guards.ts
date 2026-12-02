import { formatValue } from "./format";
import { spec, type Spec } from "./specs";
import type { GuardResult, Mandate } from "./types";

export const PRICE_GAP_LIMIT_BPS = 200;

export type GuardContext = {
  mandate: Mandate;
  trancheIndex: number;
  sizeTokens: number;
  trancheUsd: number;
  now: string;
  deadline: string;
  /** Jupiter price from a small probe quote. */
  probePriceUsd: number | null;
  /** Coingecko onchain pool price. */
  marketPriceUsd: number | null;
  /** Impact of this tranche from a fresh Jupiter quote against the probe. */
  freshImpactBps: number | null;
  /** Pool volume over the last hour, all of the token's pools. */
  lastHourVolumeUsd: number | null;
  holderAlarm: boolean;
  alarmAcknowledged: boolean;
  killSwitch: boolean;
  /** Limits after any supervisor tightening. Never looser than the mandate. */
  effectiveMaxImpactBps: number;
  effectiveMaxParticipationPct: number;
};

export type Guard = { name: string; action: "block" | "pause"; spec: Spec<GuardContext> };

export function priceGapBps(ctx: Pick<GuardContext, "probePriceUsd" | "marketPriceUsd">): number | null {
  if (!ctx.probePriceUsd || !ctx.marketPriceUsd) return null;
  return Math.abs(ctx.probePriceUsd / ctx.marketPriceUsd - 1) * 10_000;
}

export const guards = {
  killSwitch: {
    name: "killSwitch",
    action: "block",
    spec: spec<GuardContext>("killSwitch", (c) => !c.killSwitch, () => "kill switch is on"),
  },
  deadline: {
    name: "deadline",
    action: "block",
    spec: spec<GuardContext>(
      "deadline",
      (c) => Date.parse(c.now) <= Date.parse(c.deadline),
      (c) => `deadline ${formatValue(c.deadline, "time")} has passed`,
    ),
  },
  priceGap: {
    name: "priceGap",
    action: "block",
    spec: spec<GuardContext>(
      "priceGap",
      (c) => {
        const gap = priceGapBps(c);
        return gap !== null && gap <= PRICE_GAP_LIMIT_BPS;
      },
      (c) => {
        const gap = priceGapBps(c);
        return gap === null
          ? "no price to compare: Jupiter or Coingecko price missing"
          : `Jupiter price ${formatValue(c.probePriceUsd, "price")} is ${formatValue(gap, "bps")} from Coingecko ${formatValue(c.marketPriceUsd, "price")}, limit ${formatValue(PRICE_GAP_LIMIT_BPS, "bps")}`;
      },
    ),
  },
  minPrice: {
    name: "minPrice",
    action: "block",
    spec: spec<GuardContext>(
      "minPrice",
      (c) => c.mandate.minPriceUsd === undefined || (c.marketPriceUsd ?? 0) >= c.mandate.minPriceUsd,
      (c) => `price ${formatValue(c.marketPriceUsd, "price")} is under the floor ${formatValue(c.mandate.minPriceUsd, "price")}`,
    ),
  },
  impactCap: {
    name: "impactCap",
    action: "block",
    spec: spec<GuardContext>(
      "impactCap",
      (c) => c.freshImpactBps !== null && c.freshImpactBps <= c.effectiveMaxImpactBps,
      (c) =>
        c.freshImpactBps === null
          ? "no fresh quote for this size"
          : `fresh quote impact ${formatValue(c.freshImpactBps, "bps")} is over the limit ${formatValue(c.effectiveMaxImpactBps, "bps")}`,
    ),
  },
  participationCap: {
    name: "participationCap",
    action: "block",
    spec: spec<GuardContext>(
      "participationCap",
      (c) => c.lastHourVolumeUsd !== null && c.trancheUsd <= (c.effectiveMaxParticipationPct / 100) * c.lastHourVolumeUsd,
      (c) =>
        c.lastHourVolumeUsd === null
          ? "no volume data for the last hour"
          : `tranche ${formatValue(c.trancheUsd, "usd")} is more than ${formatValue(c.effectiveMaxParticipationPct, "pct")} of last hour volume ${formatValue(c.lastHourVolumeUsd, "usd")}`,
    ),
  },
  holderAlarm: {
    name: "holderAlarm",
    action: "pause",
    spec: spec<GuardContext>(
      "holderAlarm",
      (c) => !c.holderAlarm || c.alarmAcknowledged,
      () => "top holders are cutting their share; run paused until you acknowledge",
    ),
  },
} satisfies Record<string, Guard>;

/** Default order. The kill switch and deadline come first so nothing else can override them. */
export const defaultGuards: Guard[] = [
  guards.killSwitch,
  guards.deadline,
  guards.priceGap,
  guards.minPrice,
  guards.impactCap,
  guards.participationCap,
  guards.holderAlarm,
];

export type GuardTrail = Array<{ guard: string; pass: boolean; detail: string }>;

/** Chain of responsibility: runs guards in order and stops at the first failure. */
export function guardChain(list: Guard[] = defaultGuards) {
  return (ctx: GuardContext): { result: GuardResult; trail: GuardTrail } => {
    const trail: GuardTrail = [];
    for (const g of list) {
      const ok = g.spec.isSatisfiedBy(ctx);
      trail.push({ guard: g.name, pass: ok, detail: ok ? "ok" : g.spec.explain(ctx) });
      if (!ok) return { result: { pass: false, guard: g.name, reason: g.spec.explain(ctx), action: g.action }, trail };
    }
    return { result: { pass: true }, trail };
  };
}
