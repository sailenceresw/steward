import type { Mandate } from "./types";

export const SUPERVISOR_ACTIONS = ["continue", "slow", "speed_up", "pause", "abort"] as const;
export type SupervisorAction = (typeof SUPERVISOR_ACTIONS)[number];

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
