import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import {
  curveFromReport,
  obfuscateSchedule,
  planExit,
  planVolumeCheck,
  slotCapTokens,
  validateMandate,
  volumeConcentration,
  type ExitPlan,
  type HoldingReport,
  type Mandate,
  type PlanContext,
  type PlanVolumeCheck,
  type RunState,
  type VolumeProfile,
} from "@steward/core";
import { getAdapters } from "@steward/adapters";
import { getReport } from "./report";
import { scheduleSeeds } from "./schedule";

export type PlanPreview = { plan: ExitPlan; context: PlanContext; holding: HoldingReport };

function profileOf(h: HoldingReport): VolumeProfile {
  const hourly = h.profile?.hourlyUsd ?? new Array(24).fill(0);
  return {
    hourlyUsd: hourly,
    samples: hourly.map(() => 0),
    dailyUsd: hourly.reduce((a, b) => a + b, 0),
    busiestHours: h.profile?.busiestHours ?? [...hourly.keys()],
  };
}

/**
 * The volume concentration check on the plan's pool. When it flags, each hour of the plan is capped
 * at the pool's median hourly volume. Any failure leaves the check unavailable and the plan uncapped;
 * the volume share guard still runs on every sale.
 */
async function checkPlanVolume(holding: HoldingReport, poolAddress: string, now: string): Promise<PlanVolumeCheck> {
  const atMs = Math.min(Date.parse(now), Date.now());
  const at = new Date(atMs).toISOString();
  try {
    const a = getAdapters();
    const pool = (await a.coingecko.tokenPools(holding.mint)).find((p) => p.address === poolAddress);
    if (!pool) return planVolumeCheck(volumeConcentration({ volumeH1Usd: null, medianHourlyVolumeUsd: null, traders: null }), [], at, poolAddress);
    const v = await a.coingecko.volumeHour(pool, holding.mint, atMs);
    return planVolumeCheck(volumeConcentration(v.hour), v.values, at, poolAddress);
  } catch {
    return planVolumeCheck(volumeConcentration({ volumeH1Usd: null, medianHourlyVolumeUsd: null, traders: null }), [], at, poolAddress);
  }
}

/**
 * Builds a plan from a stored exit report without writing anything. With a run id, the tranche
 * times and sizes are moved by schedule obfuscation, seeded from the server's schedule secret.
 */
export async function previewPlan(scanId: string, mandate: Mandate, now = new Date().toISOString(), opts: { priceUsd?: number; runId?: string } = {}): Promise<PlanPreview> {
  const v = validateMandate(mandate);
  if (!v.ok) throw new Error(`Mandate is not valid: ${v.failures.join("; ")}`);
  const report = await getReport(scanId);
  if (!report) throw new Error("Exit report not found. Build the report again.");
  const holding = report.holdings.find((h) => h.mint === mandate.tokenMint);
  if (!holding) throw new Error("That token is not in this exit report.");
  if (!holding.curve) throw new Error("No Jupiter quotes for this token, so no plan can be made.");
  if (!holding.poolAddress)
    throw new Error(holding.launch?.onBondingCurve ? "This token is still on its StonkFun bonding curve, so there is no pool to plan sales into. Sell it on its StonkFun page or wait until it graduates." : "No pool for this token.");
  const curve = curveFromReport(holding.curve);
  // A trigger plans at the price when it fires, not the price when the report was built.
  const priceUsd = opts.priceUsd && opts.priceUsd > 0 ? opts.priceUsd : holding.values.price.value;
  const volumeCheck = await checkPlanVolume(holding, holding.poolAddress, now);
  const input = {
    mandate,
    positionTokens: holding.values.balance.value,
    priceUsd,
    impact: curve,
    profile: profileOf(holding),
    now,
    poolAddress: holding.poolAddress,
    volumeCapUsd: volumeCheck.capUsd,
  };
  const planned = planExit(input);
  let plan = planned;
  let schedule: PlanContext["schedule"] = null;
  if (opts.runId) {
    const secret = getAdapters().config.scheduleSecret;
    if (!secret) schedule = { obfuscated: false, note: "Schedule obfuscation is off: STEWARD_SCHEDULE_SECRET is not set on this server, so sales run at their planned hours and sizes." };
    else {
      const tranches = obfuscateSchedule({
        tranches: planned.tranches,
        seeds: scheduleSeeds(secret, opts.runId, planned.tranches.length),
        nowMs: Date.parse(now),
        deadlineMs: Date.parse(planned.deadline),
        capTokensAt: (ms) => slotCapTokens(input, ms),
        impactAt: (tokens) => curve.impactAt(tokens),
      });
      plan = { ...planned, tranches };
      schedule = { obfuscated: true, note: "Each sale moved 7 to 12 minutes from its planned hour and its size varied by up to 10%, within the same limits, so its timing is hard to predict." };
    }
  }
  const context: PlanContext = {
    wallet: report.wallet,
    symbol: holding.symbol,
    decimals: holding.decimals,
    positionTokens: holding.values.balance.value,
    priceUsd,
    poolAddress: holding.poolAddress,
    curve: holding.curve,
    holderAlarm: holding.holderAlarm,
    profileHourlyUsd: holding.profile?.hourlyUsd ?? new Array(24).fill(0),
    scanId,
    evidence: holding.evidence,
    tax: holding.tax ?? null,
    volumeCheck,
    schedule,
    graduatedAt: holding.launch?.graduatedAt ?? null,
  };
  return { plan, context, holding };
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export const newOwnerToken = () => randomBytes(24).toString("base64url");

/**
 * Checks the token that lets a browser control a run. Only its hash is stored, in the run's
 * first event. Runs created before tokens existed have no hash and stay open.
 */
export function assertRunOwner(s: RunState, token: string | null | undefined): void {
  if (!s.ownerTokenHash) return;
  const given = Buffer.from(sha256(token ?? ""), "hex");
  const want = Buffer.from(s.ownerTokenHash, "hex");
  if (!token || given.length !== want.length || !timingSafeEqual(given, want)) throw new Error("Only the browser that started this run can control it.");
}

/** Confirms a mandate and records the plan. Returns the new run id and the owner token, which is shown once. */
export async function createRun(args: {
  scanId: string;
  mandate: Mandate;
  ruleText: string;
  parsedBy: string;
  /** Runs of one whole-wallet exit share a group id and one owner token. */
  groupId?: string;
  ownerToken?: string;
  /** Why this token sits where it does in a whole-wallet exit. */
  priority?: { rank: number; urgent: boolean; reason: string };
}): Promise<{ runId: string; ownerToken: string; preview: PlanPreview }> {
  const a = getAdapters();
  if (args.mandate.mode === "live" && !a.config.enableLive) throw new Error("Live mode is turned off on this server. Set STEWARD_ENABLE_LIVE=true to allow it.");
  const runId = randomUUID();
  const preview = await previewPlan(args.scanId, args.mandate, new Date().toISOString(), { runId });
  if (preview.plan.tranches.length === 0) throw new Error("The plan has no tranches: volume is too thin for these limits. Loosen the limits or extend the deadline.");
  const ownerToken = args.ownerToken ?? newOwnerToken();
  await a.store.append({
    run_id: runId,
    type: "mandate_confirmed",
    payload: {
      mandate: args.mandate,
      wallet: preview.context.wallet,
      ruleText: args.ruleText,
      parsedBy: args.parsedBy,
      scanId: args.scanId,
      ownerTokenHash: sha256(ownerToken),
      ...(args.groupId ? { groupId: args.groupId, priority: args.priority ?? null } : {}),
    },
    position: 0,
  });
  await a.store.append({ run_id: runId, type: "plan_created", payload: { plan: preview.plan, context: preview.context }, position: 1 });
  return { runId, ownerToken, preview };
}

/** Ids of runs that have finished. Reads run ids only, so it stays cheap with many runs. */
export async function finishedRunIds(): Promise<Set<string>> {
  return new Set((await getAdapters().store.listSummaries("run_finished", 20_000, {})).map((r) => r.run_id));
}

export async function listRuns(limit = 50) {
  const store = getAdapters().store;
  const [created, finished] = await Promise.all([
    store.listSummaries("plan_created", limit, { symbol: ["context", "symbol"], wallet: ["context", "wallet"], tranches: ["plan", "tranches"] }),
    finishedRunIds(),
  ]);
  return created.map((r) => ({
    runId: r.run_id,
    symbol: String(r.symbol ?? "?"),
    wallet: String(r.wallet ?? ""),
    createdAt: r.created_at,
    tranches: Array.isArray(r.tranches) ? r.tranches.length : 0,
    finished: finished.has(r.run_id),
  }));
}
