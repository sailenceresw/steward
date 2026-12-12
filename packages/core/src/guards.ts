import { formatValue } from "./format";
import { lpPullCheck, type LiquidityHour } from "./liquidity";
import { spec, type Spec } from "./specs";
import { volumeBudgetUsd, volumeConcentration, type VolumeHour } from "./volume-check";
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
  /** Liquidity added and removed in the last hour, for the LP pull alarm. Missing means not gathered. */
  liquidity?: LiquidityHour;
  /** Main pool volume and unique traders against their 24h medians, for the volume concentration check. Missing means not gathered. */
  volume?: VolumeHour;
  holderAlarm: boolean;
  alarmAcknowledged: boolean;
  killSwitch: boolean;
  /** Limits after any supervisor tightening. Never looser than the mandate. */
  effectiveMaxImpactBps: number;
  effectiveMaxParticipationPct: number;
};

export type Guard = {
  name: string;
  action: "block" | "pause";
  spec: Spec<GuardContext>;
  /**
   * For guards that depend on data that may be missing. Returns the trail text when the check could
   * not run ("check unavailable: ..."), or the detail to show when it passed; null for a plain "ok".
   * An unavailable check is recorded as such and does not hold the sale back by itself.
   */
  note?: (c: GuardContext) => { unavailable: boolean; detail: string } | null;
};

const NO_LIQUIDITY: LiquidityHour = { kind: "unavailable", reason: "no liquidity data was gathered for this tick" };

/** Last hour volume, capped at the 24h median hour when the volume concentration check flags. */
function volumeBudget(c: GuardContext, lastHourVolumeUsd: number): number {
  return volumeBudgetUsd(lastHourVolumeUsd, c.volume ? volumeConcentration(c.volume) : null);
}

/** The most USD one sale may take of the last hour's volume, or null without volume data. */
export function participationRoomUsd(c: GuardContext): number | null {
  return c.lastHourVolumeUsd === null ? null : (c.effectiveMaxParticipationPct / 100) * volumeBudget(c, c.lastHourVolumeUsd);
}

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
      (c) => {
        const room = participationRoomUsd(c);
        return room !== null && c.trancheUsd <= room;
      },
      (c) => {
        if (c.lastHourVolumeUsd === null) return "no volume data for the last hour";
        const check = c.volume ? volumeConcentration(c.volume) : null;
        const budget = volumeBudget(c, c.lastHourVolumeUsd);
        if (check?.status === "flag" && budget < c.lastHourVolumeUsd) {
          return `tranche ${formatValue(c.trancheUsd, "usd")} is more than ${formatValue(c.effectiveMaxParticipationPct, "pct")} of the capped volume budget ${formatValue(budget, "usd")} (last hour volume ${formatValue(c.lastHourVolumeUsd, "usd")}); ${check.detail}`;
        }
        return `tranche ${formatValue(c.trancheUsd, "usd")} is more than ${formatValue(c.effectiveMaxParticipationPct, "pct")} of last hour volume ${formatValue(c.lastHourVolumeUsd, "usd")}`;
      },
    ),
    // The volume share limit always runs. The concentration check only adds a note, or a cap when it flags.
    note: (c) => (c.volume ? { unavailable: false, detail: volumeConcentration(c.volume).detail } : null),
  },
  lpPull: {
    name: "lpPull",
    action: "block",
    spec: spec<GuardContext>(
      "lpPull",
      (c) => lpPullCheck(c.liquidity ?? NO_LIQUIDITY).status !== "block",
      (c) => lpPullCheck(c.liquidity ?? NO_LIQUIDITY).detail,
    ),
    note: (c) => {
      const r = lpPullCheck(c.liquidity ?? NO_LIQUIDITY);
      return { unavailable: r.status === "unavailable", detail: r.detail };
    },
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
  guards.lpPull,
  guards.holderAlarm,
];

/** One entry per guard reached. `unavailable` marks a check that could not run; it is not a pass. */
export type GuardTrail = Array<{ guard: string; pass: boolean; detail: string; unavailable?: boolean }>;

/** Chain of responsibility: runs guards in order and stops at the first failure. */
export function guardChain(list: Guard[] = defaultGuards) {
  return (ctx: GuardContext): { result: GuardResult; trail: GuardTrail } => {
    const trail: GuardTrail = [];
    for (const g of list) {
      const ok = g.spec.isSatisfiedBy(ctx);
      const note = ok ? g.note?.(ctx) : null;
      if (note?.unavailable) trail.push({ guard: g.name, pass: true, detail: note.detail, unavailable: true });
      else trail.push({ guard: g.name, pass: ok, detail: ok ? (note?.detail ?? "ok") : g.spec.explain(ctx) });
      if (!ok) return { result: { pass: false, guard: g.name, reason: g.spec.explain(ctx), action: g.action }, trail };
    }
    return { result: { pass: true }, trail };
  };
}
