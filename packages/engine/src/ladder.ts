import { randomUUID } from "node:crypto";
import { formatValue, type Mandate } from "@steward/core";
import { createRun, newOwnerToken } from "./plan";
import { getReport } from "./report";

export type LadderRung = { priceAboveUsd: number; sellPct: number };

export type LadderRequest = {
  scanId: string;
  mint: string;
  rungs: LadderRung[];
  /** Optional stop under the price. Every rung carries it, so a fall exits whatever the rungs have not sold. */
  stopBelowUsd?: number;
  watchHours: number;
  deadlineHours: number;
  maxImpactBps: number;
  maxParticipationPct: number;
  mode: "paper" | "live";
};

export const MAX_RUNGS = 6;

/** Checks a ladder against the token's price in the report. Returns the problems, empty when it can be armed. */
export function ladderProblems(req: Pick<LadderRequest, "rungs" | "stopBelowUsd">, priceUsd: number): string[] {
  const out: string[] = [];
  const r = req.rungs;
  if (r.length === 0) out.push("add at least one rung");
  if (r.length > MAX_RUNGS) out.push(`a ladder has at most ${MAX_RUNGS} rungs`);
  if (r.some((x) => !(x.sellPct > 0))) out.push("every rung must sell more than 0%");
  const total = r.reduce((a, x) => a + x.sellPct, 0);
  if (total > 100 + 1e-9) out.push(`the rungs sell ${formatValue(total, "pct")} of the position, more than all of it`);
  if (r.some((x) => !(x.priceAboveUsd > priceUsd))) out.push(`every rung must sit above the current price of ${formatValue(priceUsd, "price")}`);
  if (r.some((x, i) => i > 0 && !(x.priceAboveUsd > r[i - 1].priceAboveUsd))) out.push("rung prices must go up from one rung to the next");
  if (req.stopBelowUsd !== undefined && !(req.stopBelowUsd > 0 && req.stopBelowUsd < priceUsd)) out.push(`the stop must sit under the current price of ${formatValue(priceUsd, "price")}`);
  return out;
}

/**
 * Arms one run per rung. They share a group id and one owner token, so the group page can check
 * them together. Each rung sells its own share of the position from the report, so a rung that
 * fires later does not sell a share of what is left.
 */
export async function createLadder(req: LadderRequest): Promise<{ groupId: string; ownerToken: string; runIds: string[] }> {
  const report = await getReport(req.scanId);
  if (!report) throw new Error("Report not found. Build the report again.");
  const h = report.holdings.find((x) => x.mint === req.mint);
  if (!h) throw new Error("That token is not in this report.");
  const price = h.values.price.value as number;
  const problems = ladderProblems(req, price);
  if (problems.length) throw new Error(`The ladder cannot be armed: ${problems.join("; ")}.`);

  const groupId = randomUUID();
  const ownerToken = newOwnerToken();
  const runIds: string[] = [];
  for (const [i, rung] of req.rungs.entries()) {
    const mandate: Mandate = {
      tokenMint: req.mint,
      sellFraction: rung.sellPct / 100,
      deadlineHours: req.deadlineHours,
      maxImpactBps: req.maxImpactBps,
      maxParticipationPct: req.maxParticipationPct,
      mode: req.mode,
      trigger: { priceAboveUsd: rung.priceAboveUsd, ...(req.stopBelowUsd ? { priceBelowUsd: req.stopBelowUsd } : {}), watchHours: req.watchHours },
    };
    const gain = (rung.priceAboveUsd / price - 1) * 100;
    const reason = `Sell ${formatValue(rung.sellPct, "pct")} above ${formatValue(rung.priceAboveUsd, "price")} (+${gain.toFixed(0)}%)`;
    const { runId } = await createRun({
      scanId: req.scanId,
      mandate,
      ruleText: `Take-profit ladder, rung ${i + 1} of ${req.rungs.length}: ${reason.toLowerCase()}${req.stopBelowUsd ? `, or exit under ${formatValue(req.stopBelowUsd, "price")}` : ""}`,
      parsedBy: "ladder",
      groupId,
      ownerToken,
      priority: { rank: i + 1, urgent: false, reason },
    });
    runIds.push(runId);
  }
  return { groupId, ownerToken, runIds };
}
