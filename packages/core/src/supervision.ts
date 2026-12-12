import type { Mandate } from "./types";

export const SUPERVISOR_ACTIONS = ["continue", "slow", "speed_up", "pause", "abort"] as const;
export type SupervisorAction = (typeof SUPERVISOR_ACTIONS)[number];

/** What the fixed supervisor rules look at before a sale. */
export type SupervisorSignals = {
  lastHourVolumeUsd: number | null;
  typicalHourVolumeUsd: number | null;
  priceChangeH1Pct: number | null;
  holderAlarm: boolean;
  alarmAcknowledged: boolean;
  remainingTokens: number;
  openPlannedTokens: number;
};

/** Which rule decided. "plan" means none of the others applied. */
export type SupervisorCause = "holders" | "drop" | "thinVolume" | "behind" | "plan";

/**
 * The fixed supervisor rules, first match wins. The web runner applies the action and the phone shows it
 * as advice, so both use the same thresholds. Each writes its own sentence.
 */
export function ruleDecision(s: SupervisorSignals): { action: SupervisorAction; cause: SupervisorCause } {
  if (s.holderAlarm && !s.alarmAcknowledged) return { action: "pause", cause: "holders" };
  if (s.priceChangeH1Pct !== null && s.priceChangeH1Pct <= -10) return { action: "slow", cause: "drop" };
  if (s.lastHourVolumeUsd !== null && s.typicalHourVolumeUsd && s.lastHourVolumeUsd < 0.5 * s.typicalHourVolumeUsd)
    return { action: "slow", cause: "thinVolume" };
  if (s.remainingTokens > s.openPlannedTokens * 1.05) return { action: "speed_up", cause: "behind" };
  return { action: "continue", cause: "plan" };
}

export type Proposal = {
  action: SupervisorAction;
  reason: string;
  citedValueIds: string[];
  /** Optional tighter limits. Anything looser than the mandate is ignored. */
  limits?: { maxImpactBps?: number | null; maxParticipationPct?: number | null };
};

export type AppliedProposal = {
  action: SupervisorAction;
  sizeTokens: number;
  effectiveMaxImpactBps: number;
  effectiveMaxParticipationPct: number;
  notes: string[];
};

const MULTIPLIER: Record<SupervisorAction, number> = { continue: 1, slow: 0.5, speed_up: 1.5, pause: 0, abort: 0 };

/**
 * Tighten-only rule. A proposal can shrink a tranche, pause or abort, and lower limits.
 * It can never raise a limit past the mandate, and speed_up is still clipped to the
 * impact cap at the effective limit and to what is left to sell.
 */
export function applyProposal(
  p: Proposal,
  ctx: {
    mandate: Mandate;
    plannedTokens: number;
    remainingTokens: number;
    maxTokensForImpact: (capBps: number) => number;
  },
): AppliedProposal {
  const notes: string[] = [];
  const m = ctx.mandate;
  const reqImpact = p.limits?.maxImpactBps;
  const reqPart = p.limits?.maxParticipationPct;
  const effectiveMaxImpactBps = reqImpact && reqImpact > 0 ? Math.min(m.maxImpactBps, reqImpact) : m.maxImpactBps;
  const effectiveMaxParticipationPct =
    reqPart && reqPart > 0 ? Math.min(m.maxParticipationPct, reqPart) : m.maxParticipationPct;
  if (reqImpact && reqImpact > m.maxImpactBps) notes.push("ignored a request to loosen the impact limit");
  if (reqPart && reqPart > m.maxParticipationPct) notes.push("ignored a request to loosen the participation limit");

  let size = ctx.plannedTokens * MULTIPLIER[p.action];
  const impactCap = ctx.maxTokensForImpact(effectiveMaxImpactBps);
  if (size > impactCap) {
    size = impactCap;
    notes.push("clipped to the impact cap");
  }
  if (size > ctx.remainingTokens) {
    size = ctx.remainingTokens;
    notes.push("clipped to what is left to sell");
  }
  return { action: p.action, sizeTokens: Math.max(0, size), effectiveMaxImpactBps, effectiveMaxParticipationPct, notes };
}
