/** What the share card needs from a portfolio row. */
export type ReceiptRow = {
  balanceTokens: number;
  priceUsd: number;
  /** Wallet says: balance at the pool price. */
  quotedUsd: number;
  /** Cash out from one swap of the whole balance, after impact and transfer tax. */
  realisableUsd: number | null;
};

/** What the share card needs from a planned tranche. */
export type ReceiptTranche = { at: string; sizeTokens: number; expectedOutUsd: number };

export type PlanReceipt = {
  /** Exit cost of selling the whole balance in one swap. Null when there is no quote. */
  oneSwap: { valueUsd: number; costUsd: number | null; costBps: number | null };
  /** Exit cost of the planned tranches, against the same pool price. Null when nothing is planned. */
  plan: { valueUsd: number; outUsd: number; costUsd: number; costBps: number } | null;
  tranches: number;
  /** Share of the balance the plan sells, 0 to 100. */
  coverPct: number;
  /** Hours from the first tranche to the last. Null when nothing is planned. */
  spanHours: number | null;
  /** Time of the last tranche. */
  lastAt: string | null;
};

/**
 * Exit cost of one swap next to the Exit cost of the plan. Both are measured
 * against the same pool price, so the two rates compare. Impact and transfer tax
 * are already out of both cash figures.
 */
export function planReceipt(row: ReceiptRow, tranches: ReceiptTranche[]): PlanReceipt {
  const oneSwapCost = row.realisableUsd === null ? null : Math.max(0, row.quotedUsd - row.realisableUsd);
  const oneSwap = {
    valueUsd: row.quotedUsd,
    costUsd: oneSwapCost,
    costBps: oneSwapCost === null || row.quotedUsd <= 0 ? null : (oneSwapCost / row.quotedUsd) * 10_000,
  };
  if (tranches.length === 0) {
    return { oneSwap, plan: null, tranches: 0, coverPct: 0, spanHours: null, lastAt: null };
  }
  const soldTokens = tranches.reduce((s, t) => s + t.sizeTokens, 0);
  const valueUsd = soldTokens * row.priceUsd;
  const outUsd = tranches.reduce((s, t) => s + t.expectedOutUsd, 0);
  const costUsd = Math.max(0, valueUsd - outUsd);
  const times = tranches.map((t) => Date.parse(t.at)).filter(Number.isFinite);
  const first = Math.min(...times);
  const last = Math.max(...times);
  return {
    oneSwap,
    plan: { valueUsd, outUsd, costUsd, costBps: valueUsd > 0 ? (costUsd / valueUsd) * 10_000 : 0 },
    tranches: tranches.length,
    coverPct: row.balanceTokens > 0 ? Math.min(100, (100 * soldTokens) / row.balanceTokens) : 0,
    spanHours: times.length ? (last - first) / 3_600_000 : null,
    lastAt: times.length ? new Date(last).toISOString() : null,
  };
}
