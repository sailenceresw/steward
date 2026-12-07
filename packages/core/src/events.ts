import type { AllowanceState } from "./allowance";
import type { GuardTrail } from "./guards";
import type { FillBenchmark } from "./fill";
import type { CurvePoint } from "./impact";
import type { ExitPlan } from "./planner";
import type { Proposal, AppliedProposal } from "./supervision";
import type { GuardResult, Mandate, Sourced, Tranche } from "./types";
import type { PlanVolumeCheck } from "./volume-check";

export const EVENT_TYPES = [
  "wallet_scanned",
  "report_built",
  "mandate_confirmed",
  "plan_created",
  "tick",
  "proposal",
  "guard_blocked",
  "tranche_sent",
  "fill_recorded",
  "run_control",
  "run_finished",
  "alert_subscribed",
  "alert_unsubscribed",
  "watch_alert",
  "weekly_brief",
  "delegation_approved",
  "delegation_used",
  "delegation_revoked",
  "delegation_revoke_needed",
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export type StewardEvent<P = any> = {
  id: string;
  run_id: string;
  type: EventType;
  payload: P;
  created_at: string;
  /** Place of the event in its run, 0-based. The store rejects a second event at the same position. */
  position?: number | null;
};

export type PlanContext = {
  wallet: string;
  symbol: string;
  decimals: number;
  positionTokens: number;
  priceUsd: number;
  poolAddress: string;
  curve: { refPriceUsd: number; points: CurvePoint[] };
  holderAlarm: boolean;
  /** Typical USD volume per UTC hour, from the report. */
  profileHourlyUsd: number[];
  scanId: string;
  evidence: Sourced<unknown>[];
  /** Transfer tax on the token, if any, and whether quotes already price it in. Absent on older runs. */
  tax?: { bps: number; maxFeeTokens: number | null; inQuote: boolean } | null;
  /** The volume concentration check when the plan was made. Absent on older runs. */
  volumeCheck?: PlanVolumeCheck | null;
  /** Whether the tranche times and sizes were moved by schedule obfuscation, and why not when they were not. */
  schedule?: { obfuscated: boolean; note: string } | null;
  /** When the token graduated from the StonkFun bonding curve to its pool, for the launch cooldown. */
  graduatedAt?: string | null;
};

export type FillRecord = {
  at: string;
  trancheIndex: number;
  mode: "paper" | "live";
  tokensSold: number;
  usdReceived: number;
  fillPriceUsd: number;
  expectedImpactBps: number;
  realizedImpactBps: number | null;
  benchmark: (FillBenchmark & { windowSeconds: number }) | null;
  signature?: string;
  values: Sourced<unknown>[];
};

export type TrancheState = Tranche & {
  status: "pending" | "blocked" | "awaiting_signature" | "filled" | "skipped";
  retries: number;
  plannedTokens: number;
  fill?: FillRecord;
  early?: boolean;
};

export type GuardLogEntry = {
  at: string;
  trancheIndex: number;
  result: GuardResult;
  trail: GuardTrail;
  skipped?: boolean;
};

export type ProposalLogEntry = {
  at: string;
  trancheIndex: number | null;
  proposal: Proposal;
  applied: AppliedProposal;
  by: "claude" | "rules";
};

/** `pool` is absent on snapshots saved before it was recorded. */
export type PoolSnapshot = { at: string; reserveUsd: number; priceUsd: number; pool?: string };

export type RunState = {
  runId: string;
  wallet: string;
  ruleText: string;
  mandate: Mandate | null;
  plan: ExitPlan | null;
  context: PlanContext | null;
  tranches: TrancheState[];
  proposals: ProposalLogEntry[];
  guardLog: GuardLogEntry[];
  fills: FillRecord[];
  killSwitch: boolean;
  alarmAcknowledged: boolean;
  paused: boolean;
  pendingSignature: { trancheIndex: number; requestId: string; transaction: string; sizeTokens: number; expectedImpactBps: number; probePriceUsd: number | null } | null;
  finished: { at: string; reason: string } | null;
  soldTokens: number;
  proceedsUsd: number;
  lastTickAt: string | null;
  createdAt: string | null;
  /**
   * The last live transaction that may be on its way to the chain: one signed here and handed to
   * Jupiter (signature known), or one handed to a wallet through a Blink (signature not known yet).
   * Cleared once its fill is recorded.
   */
  lastSubmission: { trancheIndex: number; signature: string | null; at: string; via: "app" | "blink" } | null;
  /** Number of events in the run. The next event written for this run goes at this position. */
  version: number;
  /** SHA-256 of the token that lets the creator's browser control the run. Null on older runs. */
  ownerTokenHash: string | null;
  /** Set when the run is one token of a whole-wallet exit. */
  groupId: string | null;
  /** When the mandate's trigger fired and why. Null while armed, and for runs without a trigger. */
  triggered: { at: string; reason: string; kind?: string } | null;
  /** What the last hourly check saw while the run was armed. */
  lastWatch: WatchCheck | null;
  /** The main pool's reserve and token price at the last tick that saved one, for the LP pull alarm. */
  lastPool: PoolSnapshot | null;
  /** The scoped allowance (devnet preview), once the wallet approved one for this run. */
  allowance: AllowanceState | null;
};

export type WatchCheck = {
  at: string;
  marketPriceUsd: number | null;
  probePriceUsd: number | null;
  holderDeltaPp: number | null;
  /** Highest price since arming, when the trigger has a trailing stop. */
  peakUsd: number | null;
  note: string;
};

/** A run with a trigger that has not fired yet sells nothing. */
export function isArmed(s: RunState): boolean {
  return !!s.mandate?.trigger && !s.triggered && !s.finished;
}

/** End of the watch window for an armed run. */
export function watchEndsAt(s: RunState): string | null {
  const t = s.mandate?.trigger;
  if (!t || !s.createdAt) return null;
  return new Date(Date.parse(s.createdAt) + t.watchHours * 3_600_000).toISOString();
}

export const MAX_RETRIES = 3;

/** Rebuilds a run from its events. Nothing is stored except the events. */
export function reduceRun(runId: string, events: StewardEvent[]): RunState {
  const s: RunState = {
    runId,
    wallet: "",
    ruleText: "",
    mandate: null,
    plan: null,
    context: null,
    tranches: [],
    proposals: [],
    guardLog: [],
    fills: [],
    killSwitch: false,
    alarmAcknowledged: false,
    paused: false,
    pendingSignature: null,
    finished: null,
    soldTokens: 0,
    proceedsUsd: 0,
    lastTickAt: null,
    createdAt: null,
    lastSubmission: null,
    version: events.length,
    ownerTokenHash: null,
    groupId: null,
    triggered: null,
    lastWatch: null,
    lastPool: null,
    allowance: null,
  };
  const sorted = [...events].sort((a, b) => a.created_at.localeCompare(b.created_at));
  for (const e of sorted) {
    const p = e.payload;
    s.createdAt ??= e.created_at;
    switch (e.type) {
      case "mandate_confirmed":
        s.mandate = p.mandate;
        s.wallet = p.wallet;
        s.ruleText = p.ruleText ?? "";
        s.ownerTokenHash = p.ownerTokenHash ?? null;
        s.groupId = p.groupId ?? null;
        break;
      case "plan_created":
        s.plan = p.plan;
        s.context = p.context;
        s.tranches = (p.plan as ExitPlan).tranches.map((t) => ({
          ...t,
          status: "pending",
          retries: 0,
          plannedTokens: t.sizeTokens,
        }));
        // A trigger firing writes a fresh plan made at that moment.
        if (p.triggered) s.triggered = { at: p.triggered.at, reason: p.triggered.reason, ...(p.triggered.kind ? { kind: p.triggered.kind } : {}) };
        break;
      case "tick":
        s.lastTickAt = p.at;
        if (p.pool) s.lastPool = { at: p.at, reserveUsd: Number(p.pool.reserveUsd), priceUsd: Number(p.pool.priceUsd), ...(p.pool.pool ? { pool: String(p.pool.pool) } : {}) };
        if (p.watch) s.lastWatch = { at: p.at, marketPriceUsd: p.watch.marketPriceUsd ?? null, probePriceUsd: p.watch.probePriceUsd ?? null, holderDeltaPp: p.watch.holderDeltaPp ?? null, peakUsd: p.watch.peakUsd ?? null, note: p.watch.note ?? "" };
        if (p.submitting && (p.signature || p.blink)) s.lastSubmission = { trancheIndex: p.trancheIndex, signature: p.signature ?? null, at: p.at, via: p.blink ? "blink" : "app" };
        break;
      case "proposal":
        s.proposals.push(p);
        if (p.applied?.action === "pause") s.paused = true;
        if (p.applied?.action === "continue" || p.applied?.action === "slow" || p.applied?.action === "speed_up") s.paused = false;
        break;
      case "guard_blocked": {
        s.guardLog.push(p);
        const t = s.tranches[p.trancheIndex];
        if (t) {
          // A wait that is not the sale's fault (the launch cooldown) does not use up a retry.
          if (p.countsAsRetry !== false) t.retries += 1;
          t.status = p.skipped ? "skipped" : "blocked";
          if (p.skipped) {
            const next = s.tranches.find((x) => x.index > t.index && (x.status === "pending" || x.status === "blocked"));
            if (next) next.sizeTokens += t.sizeTokens;
          }
        }
        if (p.result?.action === "pause") s.paused = true;
        break;
      }
      case "tranche_sent": {
        const t = s.tranches[p.trancheIndex];
        if (t) {
          t.early = !!p.early;
          t.sizeTokens = p.sizeTokens ?? t.sizeTokens;
          if (p.status === "awaiting_signature") {
            t.status = "awaiting_signature";
            s.pendingSignature = {
              trancheIndex: p.trancheIndex,
              requestId: p.requestId,
              transaction: p.transaction,
              sizeTokens: p.sizeTokens,
              expectedImpactBps: p.expectedImpactBps,
              probePriceUsd: p.probePriceUsd ?? null,
            };
          }
        }
        if (p.guardTrail) s.guardLog.push({ at: p.at, trancheIndex: p.trancheIndex, result: { pass: true }, trail: p.guardTrail });
        break;
      }
      case "fill_recorded": {
        const f = p as FillRecord;
        const t = s.tranches[f.trancheIndex];
        // A tranche fills once. A repeated record (a retried request, a double submit) changes nothing.
        if (t?.status === "filled" || (f.signature && s.fills.some((x) => x.signature === f.signature))) break;
        s.fills.push(f);
        if (t) {
          t.status = "filled";
          t.fill = f;
        }
        s.soldTokens += f.tokensSold;
        s.proceedsUsd += f.usdReceived;
        if (s.pendingSignature?.trancheIndex === f.trancheIndex) s.pendingSignature = null;
        if (s.lastSubmission?.trancheIndex === f.trancheIndex) s.lastSubmission = null;
        break;
      }
      case "run_control":
        if (p.action === "kill") s.killSwitch = true;
        if (p.action === "resume") {
          s.killSwitch = false;
          s.paused = false;
        }
        if (p.action === "ack_alarm") {
          s.alarmAcknowledged = true;
          s.paused = false;
        }
        if (p.action === "cancel_signature" && s.pendingSignature) {
          const t = s.tranches[s.pendingSignature.trancheIndex];
          if (t) t.status = "pending";
          s.pendingSignature = null;
          // Cancelling is only allowed once the last submission can no longer land.
          s.lastSubmission = null;
        }
        break;
      case "run_finished":
        s.finished = { at: p.at, reason: p.reason };
        break;
      case "delegation_approved":
        s.allowance = {
          cluster: p.cluster,
          mint: p.mint,
          programId: p.programId,
          tokenAccount: p.tokenAccount,
          delegate: p.delegate,
          decimals: p.decimals,
          approvedRaw: p.amountRaw,
          remainingRaw: p.amountRaw,
          approvedAt: p.at,
          signature: p.signature,
          used: [],
          values: p.values ?? [],
          revokeNeeded: null,
          revoked: null,
        };
        break;
      case "delegation_used":
        if (s.allowance) {
          s.allowance.remainingRaw = p.remainingRaw;
          s.allowance.used.push({ at: p.at, trancheIndex: p.trancheIndex, amountRaw: p.amountRaw, remainingRaw: p.remainingRaw });
          s.allowance.values.push(...(p.values ?? []));
        }
        break;
      case "delegation_revoke_needed":
        if (s.allowance && !s.allowance.revoked) s.allowance.revokeNeeded ??= { at: p.at, reason: p.reason };
        break;
      case "delegation_revoked":
        if (s.allowance) s.allowance.revoked = { at: p.at, signature: p.signature ?? null };
        break;
    }
  }
  return s;
}

export function remainingTokens(s: RunState): number {
  if (!s.plan) return 0;
  return Math.max(0, s.plan.targetTokens - s.soldTokens);
}

/** The next tranche to act on: the first pending or blocked one that is due, or the first at all when forced. */
export function nextDueTranche(s: RunState, now: string, force = false): TrancheState | null {
  const open = s.tranches.filter((t) => t.status === "pending" || t.status === "blocked");
  if (open.length === 0) return null;
  if (force) return open[0];
  const due = open.filter((t) => Date.parse(t.at) <= Date.parse(now));
  return due[0] ?? null;
}

export function isRunComplete(s: RunState): boolean {
  return s.tranches.length > 0 && s.tranches.every((t) => t.status === "filled" || t.status === "skipped");
}
