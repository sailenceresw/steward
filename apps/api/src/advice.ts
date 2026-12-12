import type { ExitRow } from "@steward-pocket/desk";
import { ruleDecision, type SupervisorAction, type SupervisorCause } from "@steward/core";
import type { RunRecord } from "./store";

export type Advice = {
  /** The pending sale this is about. */
  trancheIndex: number;
  action: SupervisorAction;
  cause: SupervisorCause;
  reason: string;
  /** Fixed rules, no model. */
  by: "rules";
  /** When the market was read. */
  at: string;
};

function usd(value: number): string {
  return `$${value.toLocaleString("en-US", { maximumFractionDigits: value >= 100 ? 0 : 2 })}`;
}

function tokens(value: number): string {
  return value.toLocaleString("en-US", { maximumFractionDigits: value >= 100 ? 0 : 4 });
}

/**
 * What the supervisor rules say about the next sale, from the market as it is now. It is advice: the size,
 * the time, the limits and the checks of the sale stay as they were, and only the wallet can sign it.
 * Null when nothing is waiting to be signed.
 */
export function adviceFor(run: RunRecord, row: Pick<ExitRow, "holder" | "priceChange1hPct" | "priceUsd" | "volumeH1Usd">, nowMs: number): Advice | null {
  if (run.killed || (run.watch && !run.watch.firedAt)) return null;
  const pending = run.tranches.filter((t) => t.status === "pending").sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const next = pending[0];
  if (!next) return null;
  const sum = (list: RunRecord["tranches"]) => list.reduce((total, t) => total + t.sizeTokens, 0);
  const open = sum(pending);
  const remaining = sum(run.tranches.filter((t) => t.status !== "signed"));
  // This hour's volume only matters to a sale that can be signed now. A later sale gets its own hour.
  const due = Date.parse(next.at) <= nowMs;
  // A flat guess from the 24 hour total says nothing about this hour, so it is not compared.
  const typical = run.volumeAssumed ? null : (run.hourlyUsd[new Date(nowMs).getUTCHours()] ?? null);
  const change = row.priceChange1hPct ?? null;
  const { action, cause } = ruleDecision({
    lastHourVolumeUsd: due ? row.volumeH1Usd : null,
    typicalHourVolumeUsd: typical,
    priceChangeH1Pct: change,
    holderAlarm: !!row.holder?.flagged,
    alarmAcknowledged: run.acknowledgedHolder,
    remainingTokens: remaining,
    openPlannedTokens: open,
  });
  const reason: Record<SupervisorCause, string> = {
    holders: `The biggest holders are selling. Their share is down ${Math.abs(row.holder?.deltaPp ?? 0).toFixed(1)} points. Think twice before you sign into that.`,
    drop: `The price fell ${Math.abs(change ?? 0).toFixed(1)}% in the last hour. ${due ? "Selling now adds to the drop. You can wait and sign later, before the deadline." : "Look again before you sign. You can also sign later than planned, before the deadline."}`,
    thinVolume: `Only ${usd(row.volumeH1Usd ?? 0)} traded in the last hour, against about ${usd(typical ?? 0)} usual for this hour. Your sale would stand out more than planned.`,
    behind: `Some sales were stopped by a check, so ${tokens(remaining - open)} tokens are left that no waiting sale covers. Plan a new exit for them.`,
    plan: due ? "Nothing in the last hour argues against this sale." : "Nothing in the last hour argues against this plan. Steward looks again when the sale is due.",
  };
  // The share-of-volume check would hold this sale now. Say so before the user taps and is refused.
  const share = run.mandate.maxParticipationPct;
  const saleUsd = next.sizeTokens * row.priceUsd;
  if (due && cause !== "holders" && row.volumeH1Usd !== null && saleUsd > (share / 100) * row.volumeH1Usd) {
    return {
      trancheIndex: next.index,
      action: "slow",
      cause: "thinVolume",
      reason: `This sale is about ${usd(saleUsd)}. Only ${usd(row.volumeH1Usd)} traded in the last hour and your limit is ${share}% of that, so the check would hold it now. Try again in a busier hour.`,
      by: "rules",
      at: new Date(nowMs).toISOString(),
    };
  }
  return { trancheIndex: next.index, action, cause, reason: reason[cause], by: "rules", at: new Date(nowMs).toISOString() };
}
