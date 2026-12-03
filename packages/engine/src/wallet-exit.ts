import { randomUUID } from "node:crypto";
import { effectiveTaxBps, type HoldingReport, type Mandate, type RunState } from "@steward/core";
import { getAdapters } from "@steward/adapters";
import { createRun, newOwnerToken, previewPlan } from "./plan";
import { getReport } from "./report";
import { loadRun } from "./runner";

export type WalletExitRequest = {
  scanId: string;
  /** Tokens to exit. Empty or missing means every token that can be planned. */
  mints?: string[];
  sellFraction: number;
  deadlineHours: number;
  maxImpactBps: number;
  maxParticipationPct: number;
};

export type WalletExitRow = {
  mint: string;
  symbol: string;
  rank: number;
  urgent: boolean;
  reason: string;
  deadlineHours: number;
  sales: number;
  targetTokens: number;
  plannedTokens: number;
  coveragePct: number;
  expectedProceedsUsd: number;
  markedUsd: number;
  firstSaleAt: string | null;
};

export type WalletExitPreview = {
  scanId: string;
  wallet: string;
  rows: WalletExitRow[];
  skipped: Array<{ mint: string; symbol: string; reason: string }>;
  totals: { markedUsd: number; expectedProceedsUsd: number; sales: number; tokens: number };
};

const RISK_FLAGS = new Set(["mint_authority", "freeze_authority", "honeypot"]);
const MIN_URGENT_HOURS = 6;

/** Why a token is urgent, or null. Holders leaving and contract risks both argue for getting out sooner. */
export function urgency(h: HoldingReport): string | null {
  if (h.holderAlarm) return "top holders are selling";
  const flag = h.flags.find((f) => RISK_FLAGS.has(f.code));
  if (flag) return flag.code === "honeypot" ? "honeypot risk" : `${flag.code.replace("_", " ")} is still active`;
  return null;
}

/**
 * Exit order for a wallet: urgent tokens first, then the slowest exits, because a token that
 * needs days of volume has to start selling now to finish by the deadline.
 */
export function exitOrder(holdings: HoldingReport[]): Array<{ h: HoldingReport; urgent: boolean; reason: string }> {
  const days = (h: HoldingReport) => (h.values.daysToExit.value as number | null) ?? Number.POSITIVE_INFINITY;
  return holdings
    .map((h) => {
      const u = urgency(h);
      const d = days(h);
      return { h, urgent: !!u, reason: u ?? (Number.isFinite(d) ? (d >= 1 ? "slow exit, starts early" : "quick exit") : "no clean exit at these limits") };
    })
    .sort((a, b) => Number(b.urgent) - Number(a.urgent) || days(b.h) - days(a.h));
}

function mandateFor(req: WalletExitRequest, mint: string, urgent: boolean): Mandate {
  return {
    tokenMint: mint,
    sellFraction: req.sellFraction,
    deadlineHours: urgent ? Math.max(MIN_URGENT_HOURS, Math.round(req.deadlineHours / 2)) : req.deadlineHours,
    maxImpactBps: req.maxImpactBps,
    maxParticipationPct: req.maxParticipationPct,
    mode: "paper",
  };
}

/** Plans every chosen token with the wallet's limits, in exit order. Writes nothing. */
export async function previewWalletExit(req: WalletExitRequest): Promise<WalletExitPreview> {
  const report = await getReport(req.scanId);
  if (!report) throw new Error("Exit report not found. Build the report again.");
  const chosen = req.mints?.length ? report.holdings.filter((h) => req.mints!.includes(h.mint)) : report.holdings;
  const rows: WalletExitRow[] = [];
  const skipped: WalletExitPreview["skipped"] = [];
  for (const { h, urgent, reason } of exitOrder(chosen)) {
    if (!h.curve || !h.poolAddress) {
      skipped.push({ mint: h.mint, symbol: h.symbol, reason: !h.curve ? "no Jupiter route" : "no pool" });
      continue;
    }
    const mandate = mandateFor(req, h.mint, urgent);
    try {
      const { plan, context } = await previewPlan(req.scanId, mandate);
      if (plan.tranches.length === 0) {
        skipped.push({ mint: h.mint, symbol: h.symbol, reason: "volume too thin for these limits" });
        continue;
      }
      rows.push({
        mint: h.mint,
        symbol: h.symbol,
        rank: rows.length + 1,
        urgent,
        reason,
        deadlineHours: mandate.deadlineHours,
        sales: plan.tranches.length,
        targetTokens: plan.targetTokens,
        plannedTokens: plan.plannedTokens,
        coveragePct: plan.targetTokens > 0 ? (100 * plan.plannedTokens) / plan.targetTokens : 0,
        // Priced at the market price less impact, so every sale also loses its transfer tax.
        expectedProceedsUsd: plan.tranches.reduce((a, t) => a + t.sizeTokens * context.priceUsd * (1 - t.expectedImpactBps / 10_000) * (1 - effectiveTaxBps(t.sizeTokens, context.tax) / 10_000), 0),
        markedUsd: h.values.marked.value * req.sellFraction,
        firstSaleAt: plan.tranches[0]?.at ?? null,
      });
    } catch (err) {
      skipped.push({ mint: h.mint, symbol: h.symbol, reason: (err as Error).message });
    }
  }
  return {
    scanId: req.scanId,
    wallet: report.wallet,
    rows,
    skipped,
    totals: {
      markedUsd: rows.reduce((a, r) => a + r.markedUsd, 0),
      expectedProceedsUsd: rows.reduce((a, r) => a + r.expectedProceedsUsd, 0),
      sales: rows.reduce((a, r) => a + r.sales, 0),
      tokens: rows.length,
    },
  };
}

/** Starts one paper run per planned token. They share a group id and one owner token, shown once. */
export async function createWalletExit(req: WalletExitRequest): Promise<{ groupId: string; ownerToken: string; runIds: string[]; skipped: WalletExitPreview["skipped"] }> {
  const preview = await previewWalletExit(req);
  if (preview.rows.length === 0) throw new Error("No token in this selection can be planned with these limits.");
  const groupId = randomUUID();
  const ownerToken = newOwnerToken();
  const runIds: string[] = [];
  for (const r of preview.rows) {
    const { runId } = await createRun({
      scanId: req.scanId,
      mandate: mandateFor(req, r.mint, r.urgent),
      ruleText: `Whole-wallet exit, #${r.rank} of ${preview.rows.length}: ${r.reason}`,
      parsedBy: "wallet",
      groupId,
      ownerToken,
      priority: { rank: r.rank, urgent: r.urgent, reason: r.reason },
    });
    runIds.push(runId);
  }
  return { groupId, ownerToken, runIds, skipped: preview.skipped };
}

export type WalletExitState = { groupId: string; wallet: string; runs: Array<RunState & { priority: { rank: number; urgent: boolean; reason: string } | null }> };

/** Every run of a whole-wallet exit, in exit order. */
export async function loadWalletExit(groupId: string): Promise<WalletExitState | null> {
  const rows = await getAdapters().store.listSummaries("mandate_confirmed", 20_000, { groupId: ["groupId"], rank: ["priority", "rank"], urgent: ["priority", "urgent"], reason: ["priority", "reason"] });
  const mine = rows.filter((r) => r.groupId === groupId);
  if (mine.length === 0) return null;
  const runs = await Promise.all(
    mine.map(async (r) => ({
      ...(await loadRun(r.run_id)),
      priority: typeof r.rank === "number" ? { rank: r.rank, urgent: r.urgent === true, reason: String(r.reason ?? "") } : null,
    })),
  );
  runs.sort((a, b) => (a.priority?.rank ?? 99) - (b.priority?.rank ?? 99));
  return { groupId, wallet: runs[0].wallet, runs };
}
