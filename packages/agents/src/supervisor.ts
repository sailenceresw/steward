import { z } from "zod";
import { checkGrounding, SUPERVISOR_ACTIONS, type Proposal, type Sourced } from "@steward/core";
import { describeError, getClaude, structured } from "./llm";

export type SupervisorInput = {
  symbol: string;
  /** Values the supervisor sees this tick; it may cite only these. */
  values: Sourced<unknown>[];
  signals: {
    lastHourVolumeUsd: number | null;
    typicalHourVolumeUsd: number | null;
    priceChangeH1Pct: number | null;
    holderAlarm: boolean;
    alarmAcknowledged: boolean;
    remainingTokens: number;
    openPlannedTokens: number;
    hoursToDeadline: number;
  };
  ids: {
    lastHourVolume?: string;
    typicalHourVolume?: string;
    priceChangeH1?: string;
    holderDelta?: string;
    remaining?: string;
  };
};

export type SupervisorResult = { proposal: Proposal; by: "claude" | "rules"; rejected?: string };

/** Deterministic supervisor. Used when no model is configured and as the fallback for invalid output. */
export function ruleSupervisor(inp: SupervisorInput): Proposal {
  const s = inp.signals;
  const cite = (...ids: Array<string | undefined>) => ids.filter((x): x is string => !!x);
  // A placeholder only when the value exists, otherwise plain words.
  const ph = (id: string | undefined, words: string) => (id ? `{{v:${id}}}` : words);
  if (s.holderAlarm && !s.alarmAcknowledged)
    return {
      action: "pause",
      reason: `Top holders are cutting their share (${ph(inp.ids.holderDelta, "see the exit report")}); waiting for you to confirm.`,
      citedValueIds: cite(inp.ids.holderDelta),
    };
  if (s.priceChangeH1Pct !== null && s.priceChangeH1Pct <= -10)
    return {
      action: "slow",
      reason: `Price moved ${ph(inp.ids.priceChangeH1, "sharply")} in the last hour; selling half size to avoid adding to the drop.`,
      citedValueIds: cite(inp.ids.priceChangeH1),
    };
  if (s.lastHourVolumeUsd !== null && s.typicalHourVolumeUsd && s.lastHourVolumeUsd < 0.5 * s.typicalHourVolumeUsd)
    return {
      action: "slow",
      reason: `Last hour volume ${ph(inp.ids.lastHourVolume, "")} is well under the usual ${ph(inp.ids.typicalHourVolume, "level")} for this hour.`.replace("  ", " "),
      citedValueIds: cite(inp.ids.lastHourVolume, inp.ids.typicalHourVolume),
    };
  if (s.remainingTokens > s.openPlannedTokens * 1.05)
    return {
      action: "speed_up",
      reason: `Behind schedule: ${ph(inp.ids.remaining, "more is left than the remaining tranches cover")}${inp.ids.remaining ? " left to sell" : ""}.`,
      citedValueIds: cite(inp.ids.remaining),
    };
  return { action: "continue", reason: "Conditions match the plan.", citedValueIds: [] };
}

const ProposalSchema = z.object({
  action: z.enum(SUPERVISOR_ACTIONS),
  reason: z.string(),
  citedValueIds: z.array(z.string()),
  tighterMaxImpactBps: z.number().nullable(),
  tighterMaxParticipationPct: z.number().nullable(),
});

const SYSTEM = `You supervise a running token exit, one hourly tick at a time. Propose exactly one action:
- continue: sell the planned tranche
- slow: sell half the planned size
- speed_up: sell more than planned (hard limits still apply)
- pause: skip this tick
- abort: stop the exit

You can also propose tighter limits (a lower impact cap in bps or a lower share of volume). You can never loosen limits; looser values are ignored.

Write the reason in one sentence. Never type a digit: refer to figures only with placeholders {{v:ID}} from the value list, and list every ID you used in citedValueIds. Prefer continue unless the data gives a clear reason.`;

export async function supervise(inp: SupervisorInput): Promise<SupervisorResult> {
  const fallback = ruleSupervisor(inp);
  if (!getClaude()) return { proposal: fallback, by: "rules" };
  const ids = new Set(inp.values.map((v) => v.id));
  try {
    const out = await structured(ProposalSchema, {
      system: SYSTEM,
      user: `Token: ${inp.symbol}\nHolder alarm: ${inp.signals.holderAlarm ? (inp.signals.alarmAcknowledged ? "on, acknowledged by the trader" : "on") : "off"}\n\nValues:\n${inp.values
        .map((v) => `- ${v.id}: ${v.label} = ${JSON.stringify(v.value)} ${v.unit ?? ""}`)
        .join("\n")}`,
      effort: "medium",
      maxTokens: 4000,
    });
    const bad = out.citedValueIds.filter((id) => !ids.has(id));
    const g = checkGrounding(out.reason, ids);
    if (bad.length || !g.ok) {
      return { proposal: fallback, by: "rules", rejected: [bad.length ? `cited unknown ids ${bad.join(", ")}` : "", g.ok ? "" : g.errors.join("; ")].filter(Boolean).join("; ") };
    }
    return {
      proposal: {
        action: out.action,
        reason: out.reason,
        citedValueIds: out.citedValueIds,
        limits: { maxImpactBps: out.tighterMaxImpactBps, maxParticipationPct: out.tighterMaxParticipationPct },
      },
      by: "claude",
    };
  } catch (err) {
    return { proposal: fallback, by: "rules", rejected: describeError(err) };
  }
}
