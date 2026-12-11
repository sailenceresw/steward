import type { GuardName, GuardOutcome, GuardTrailEntry, Mandate } from "./types";
import { usdText } from "./text";

export const PRICE_GAP_LIMIT_BPS = 200;
export const LP_PULL_LIMIT_PCT = 15;

export type LiquidityHour =
  | { kind: "events"; addedUsd: number; removedUsd: number; depthNowUsd: number }
  | { kind: "unavailable"; reason: string };

export type GuardContext = {
  mandate: Mandate;
  now: string;
  deadline: string;
  trancheUsd: number;
  /** Jupiter probe price. Null when Jupiter was not asked. */
  probePriceUsd: number | null;
  /** CoinGecko pool price. */
  marketPriceUsd: number | null;
  freshImpactBps: number | null;
  lastHourVolumeUsd: number | null;
  liquidity: LiquidityHour;
  holderAlarm: boolean;
  alarmAcknowledged: boolean;
  killSwitch: boolean;
  /**
   * Judge mode has no Jupiter. The probe is set equal to the CoinGecko price
   * and the trail says so. A missing price on a live sale still fails closed.
   */
  paperPriceGap: boolean;
};

export function priceGapBps(probe: number | null, market: number | null): number | null {
  if (!probe || !market) return null;
  return Math.abs(probe / market - 1) * 10_000;
}

export function lpRemovedPct(hour: LiquidityHour): number | null {
  if (hour.kind !== "events") return null;
  const net = hour.removedUsd - hour.addedUsd;
  const before = hour.depthNowUsd + Math.max(0, net);
  if (!(before > 0)) return null;
  return (100 * Math.max(0, net)) / before;
}

type Step = {
  name: GuardName;
  action: "block" | "pause";
  ok: (c: GuardContext) => boolean;
  explain: (c: GuardContext) => string;
  note?: (c: GuardContext) => { unavailable: boolean; detail: string } | null;
};

const steps: Step[] = [
  {
    name: "killSwitch",
    action: "block",
    ok: (c) => !c.killSwitch,
    explain: () => "kill switch is on",
  },
  {
    name: "deadline",
    action: "block",
    ok: (c) => Date.parse(c.now) <= Date.parse(c.deadline),
    explain: (c) => `deadline ${c.deadline} has passed`,
  },
  {
    name: "priceGap",
    action: "block",
    ok: (c) => {
      const gap = priceGapBps(c.probePriceUsd, c.marketPriceUsd);
      return gap !== null && gap <= PRICE_GAP_LIMIT_BPS;
    },
    explain: (c) => {
      const gap = priceGapBps(c.probePriceUsd, c.marketPriceUsd);
      if (gap === null) return "no price to compare: Jupiter or CoinGecko price missing";
      return `Jupiter ${usdText(c.probePriceUsd)} is ${gap.toFixed(0)} bps from CoinGecko ${usdText(c.marketPriceUsd)}, limit ${PRICE_GAP_LIMIT_BPS} bps`;
    },
    note: (c) =>
      c.paperPriceGap
        ? {
            unavailable: false,
            detail: "Paper check: Jupiter has no devnet, so the probe is the CoinGecko price and the gap is 0. This is not a live Jupiter comparison.",
          }
        : null,
  },
  {
    name: "minPrice",
    action: "block",
    ok: (c) => c.mandate.minPriceUsd === undefined || (c.marketPriceUsd ?? 0) >= c.mandate.minPriceUsd,
    explain: (c) => `price ${usdText(c.marketPriceUsd)} is under the floor ${usdText(c.mandate.minPriceUsd)}`,
  },
  {
    name: "impactCap",
    action: "block",
    ok: (c) => c.freshImpactBps !== null && c.freshImpactBps <= c.mandate.maxImpactBps,
    explain: (c) =>
      c.freshImpactBps === null
        ? "no fresh quote for this size"
        : `impact ${c.freshImpactBps.toFixed(0)} bps is over the limit ${c.mandate.maxImpactBps} bps`,
  },
  {
    name: "participationCap",
    action: "block",
    ok: (c) => c.lastHourVolumeUsd !== null && c.trancheUsd <= (c.mandate.maxParticipationPct / 100) * c.lastHourVolumeUsd,
    explain: (c) => {
      if (c.lastHourVolumeUsd === null) return "no volume data for the last hour";
      return `tranche ${usdText(c.trancheUsd)} is more than ${c.mandate.maxParticipationPct}% of last hour volume ${usdText(c.lastHourVolumeUsd)}`;
    },
  },
  {
    name: "lpPull",
    action: "block",
    ok: (c) => {
      const pct = lpRemovedPct(c.liquidity);
      return pct === null || pct <= LP_PULL_LIMIT_PCT;
    },
    explain: (c) => {
      const pct = lpRemovedPct(c.liquidity);
      return `LP pull: ${pct?.toFixed(1) ?? "?"}% of pool depth was removed in the last hour, limit ${LP_PULL_LIMIT_PCT}%`;
    },
    note: (c) => {
      if (c.liquidity.kind === "unavailable") return { unavailable: true, detail: `check unavailable: ${c.liquidity.reason}` };
      const pct = lpRemovedPct(c.liquidity);
      return { unavailable: false, detail: `${(pct ?? 0).toFixed(1)}% of pool depth removed in the last hour, from CoinGecko liquidity events` };
    },
  },
  {
    name: "holderAlarm",
    action: "pause",
    ok: (c) => !c.holderAlarm || c.alarmAcknowledged,
    explain: () => "top holders are cutting their share; paused until you acknowledge",
  },
];

/** Runs the eight checks in order and stops at the first real failure. An unavailable check is recorded and does not block. */
export function runGuards(ctx: GuardContext): GuardOutcome {
  const trail: GuardTrailEntry[] = [];
  for (const step of steps) {
    const ok = step.ok(ctx);
    const note = ok ? step.note?.(ctx) : null;
    if (note?.unavailable) {
      trail.push({ guard: step.name, pass: true, detail: note.detail, unavailable: true });
      continue;
    }
    trail.push({ guard: step.name, pass: ok, detail: ok ? (note?.detail ?? "ok") : step.explain(ctx) });
    if (!ok) {
      return { pass: false, guard: step.name, reason: step.explain(ctx), action: step.action, trail };
    }
  }
  return { pass: true, trail };
}
