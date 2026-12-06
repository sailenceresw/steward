import type { Mandate, Tranche } from "./types";
import type { VolumeProfile } from "./metrics";

/** Anything that can say how much a sell of a given size moves the price. */
export interface ImpactModel {
  impactAt(tokens: number): number;
  maxTokensForImpact(capBps: number): number;
}

export type PlanInput = {
  mandate: Mandate;
  positionTokens: number;
  priceUsd: number;
  impact: ImpactModel;
  profile: VolumeProfile;
  now: string;
  poolAddress: string;
  minTrancheUsd?: number;
  /**
   * Upper bound on any hour's volume. Set to the 24h median hourly volume when the volume
   * concentration check flags, so a burst from a few wallets does not enlarge the plan.
   */
  volumeCapUsd?: number | null;
};

export type ExitPlan = {
  tranches: Tranche[];
  targetTokens: number;
  plannedTokens: number;
  shortfallTokens: number;
  impactCapTokens: number;
  slotsConsidered: number;
  deadline: string;
};

const HOUR = 3_600_000;

export function ceilToHour(iso: string): number {
  const t = Date.parse(iso);
  return Math.ceil(t / HOUR) * HOUR;
}

/**
 * Sizes and schedules an exit. Each hourly slot before the deadline can take
 * the smaller of the impact-capped size and a share of that hour's typical volume.
 * The busiest slots are filled first; tranches come back in time order.
 */
export function planExit(input: PlanInput): ExitPlan {
  const { mandate, positionTokens, priceUsd, impact, profile, now, poolAddress } = input;
  const minTrancheUsd = input.minTrancheUsd ?? 1;
  const targetTokens = positionTokens * mandate.sellFraction;
  const impactCapTokens = Math.max(0, impact.maxTokensForImpact(mandate.maxImpactBps));
  const nowMs = Date.parse(now);
  const deadlineMs = nowMs + mandate.deadlineHours * HOUR;
  const start = ceilToHour(now);

  type Slot = { t: number; volume: number; capacity: number };
  const slots: Slot[] = [];
  for (let t = start; t < deadlineMs; t += HOUR) {
    const typical = profile.hourlyUsd[new Date(t).getUTCHours()] ?? 0;
    const volume = input.volumeCapUsd != null ? Math.min(typical, input.volumeCapUsd) : typical;
    const partTokens = priceUsd > 0 ? ((mandate.maxParticipationPct / 100) * volume) / priceUsd : 0;
    slots.push({ t, volume, capacity: Math.max(0, Math.min(impactCapTokens, partTokens)) });
  }

  const ranked = [...slots].sort((a, b) => b.volume - a.volume || a.t - b.t);
  const chosen: Array<{ t: number; size: number }> = [];
  let left = targetTokens;
  for (const s of ranked) {
    if (left <= 0) break;
    const size = Math.min(s.capacity, left);
    if (size * priceUsd < minTrancheUsd) continue;
    chosen.push({ t: s.t, size });
    left -= size;
  }
  chosen.sort((a, b) => a.t - b.t);

  const tranches: Tranche[] = chosen.map((c, index) => ({
    index,
    at: new Date(c.t).toISOString(),
    sizeTokens: c.size,
    expectedImpactBps: impact.impactAt(c.size),
    poolAddress,
  }));
  const plannedTokens = tranches.reduce((a, t) => a + t.sizeTokens, 0);
  const rawShortfall = targetTokens - plannedTokens;
  return {
    tranches,
    targetTokens,
    plannedTokens,
    // Floating-point residue from interpolation is not a real shortfall.
    shortfallTokens: rawShortfall > targetTokens * 1e-9 ? rawShortfall : 0,
    impactCapTokens,
    slotsConsidered: slots.length,
    deadline: new Date(deadlineMs).toISOString(),
  };
}
