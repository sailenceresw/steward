import { randomUUID } from "node:crypto";
import { curveFromReport, planExit, validateMandate, type ExitPlan, type HoldingReport, type Mandate, type PlanContext, type VolumeProfile } from "@steward/core";
import { getAdapters } from "@steward/adapters";
import { getReport } from "./report";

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

/** Builds a plan from a stored exit report without writing anything. */
export async function previewPlan(scanId: string, mandate: Mandate, now = new Date().toISOString()): Promise<PlanPreview> {
  const v = validateMandate(mandate);
  if (!v.ok) throw new Error(`Mandate is not valid: ${v.failures.join("; ")}`);
  const report = await getReport(scanId);
  if (!report) throw new Error("Exit report not found. Build the report again.");
  const holding = report.holdings.find((h) => h.mint === mandate.tokenMint);
  if (!holding) throw new Error("That token is not in this exit report.");
  if (!holding.curve) throw new Error("No Jupiter quotes for this token, so no plan can be made.");
  if (!holding.poolAddress) throw new Error("No pool for this token.");
  const curve = curveFromReport(holding.curve);
  const priceUsd = holding.values.price.value;
  const plan = planExit({
    mandate,
    positionTokens: holding.values.balance.value,
    priceUsd,
    impact: curve,
    profile: profileOf(holding),
    now,
    poolAddress: holding.poolAddress,
  });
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
  };
  return { plan, context, holding };
}

/** Confirms a mandate and records the plan. Returns the new run id. */
export async function createRun(args: { scanId: string; mandate: Mandate; ruleText: string; parsedBy: string }): Promise<{ runId: string; preview: PlanPreview }> {
  const a = getAdapters();
  if (args.mandate.mode === "live" && !a.config.enableLive) throw new Error("Live mode is turned off on this server. Set STEWARD_ENABLE_LIVE=true to allow it.");
  const preview = await previewPlan(args.scanId, args.mandate);
  if (preview.plan.tranches.length === 0) throw new Error("The plan has no tranches: volume is too thin for these limits. Loosen the limits or extend the deadline.");
  const runId = randomUUID();
  await a.store.append({
    run_id: runId,
    type: "mandate_confirmed",
    payload: { mandate: args.mandate, wallet: preview.context.wallet, ruleText: args.ruleText, parsedBy: args.parsedBy, scanId: args.scanId },
    position: 0,
  });
  await a.store.append({ run_id: runId, type: "plan_created", payload: { plan: preview.plan, context: preview.context }, position: 1 });
  return { runId, preview };
}

export async function listRuns(limit = 50) {
  const store = getAdapters().store;
  const created = await store.listByType("plan_created", limit);
  const finished = new Set((await store.listByType("run_finished", 500)).map((e) => e.run_id));
  return created.map((e) => ({
    runId: e.run_id,
    symbol: e.payload.context?.symbol as string,
    wallet: e.payload.context?.wallet as string,
    createdAt: e.created_at,
    tranches: e.payload.plan?.tranches?.length as number,
    finished: finished.has(e.run_id),
  }));
}
