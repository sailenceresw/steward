import { ImpactCurve } from "./impact";
import type { Mandate, Tranche } from "./types";

const HOUR = 3_600_000;

export type PlanInput = {
  mandate: Mandate;
  positionTokens: number;
  priceUsd: number;
  impact: ImpactCurve;
  hourlyUsd: number[];
  now: string;
  poolAddress: string;
  minTrancheUsd?: number;
};

export type ExitPlan = {
  tranches: Tranche[];
  targetTokens: number;
  plannedTokens: number;
  shortfallTokens: number;
  deadline: string;
};

function slotVolume(hourlyUsd: number[], tMs: number): number {
  return hourlyUsd[new Date(tMs).getUTCHours()] ?? 0;
}

/**
 * Fill the busiest hours first, each capped by impact and by a share of that
 * hour's typical volume. Tranches come back in time order.
 */
export function planExit(input: PlanInput): ExitPlan {
  const { mandate, positionTokens, priceUsd, impact, now, poolAddress } = input;
  const minTrancheUsd = input.minTrancheUsd ?? 1;
  const targetTokens = positionTokens * mandate.sellFraction;
  const nowMs = Date.parse(now);
  const deadlineMs = nowMs + mandate.deadlineHours * HOUR;
  const start = Math.ceil(nowMs / HOUR) * HOUR;
  const slots: Array<{ t: number; volume: number; capacity: number }> = [];
  for (let t = start; t < deadlineMs; t += HOUR) {
    const volume = slotVolume(input.hourlyUsd, t);
    const impactCap = Math.max(0, impact.maxTokensForImpact(mandate.maxImpactBps));
    const partTokens = priceUsd > 0 ? ((mandate.maxParticipationPct / 100) * volume) / priceUsd : 0;
    slots.push({ t, volume, capacity: Math.max(0, Math.min(impactCap, partTokens)) });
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
    expectedOutUsd: impact.proceedsUsd(c.size),
    poolAddress,
  }));
  const plannedTokens = tranches.reduce((a, t) => a + t.sizeTokens, 0);
  const rawShortfall = targetTokens - plannedTokens;
  return {
    tranches,
    targetTokens,
    plannedTokens,
    shortfallTokens: rawShortfall > targetTokens * 1e-9 ? rawShortfall : 0,
    deadline: new Date(deadlineMs).toISOString(),
  };
}
