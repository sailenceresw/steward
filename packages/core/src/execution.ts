import type { PoolTrade, Sourced } from "./types";
import { vwap } from "./fill";

/** One DEX trade made by a wallet, as Coingecko reports it. */
export type WalletTrade = {
  ts: number;
  txHash: string;
  pool: string;
  dex: string;
  fromMint: string;
  toMint: string;
  fromAmount: number;
  toAmount: number;
  priceFromUsd: number;
  priceToUsd: number;
  volumeUsd: number;
};

/** The long-tail side of a trade: which token was bought or sold, how much, and at what price. */
export type SwapLeg = {
  ts: number;
  txHash: string;
  pool: string;
  dex: string;
  mint: string;
  side: "buy" | "sell";
  tokens: number;
  priceUsd: number;
  volumeUsd: number;
};

/**
 * Picks the token that matters in a trade. Stablecoins and SOL are the quote side; a trade between
 * two of them is not a long-tail swap and is dropped.
 */
export function swapLeg(t: WalletTrade, quoteMints: Set<string>): SwapLeg | null {
  const base = { ts: t.ts, txHash: t.txHash, pool: t.pool, dex: t.dex, volumeUsd: t.volumeUsd };
  if (!quoteMints.has(t.fromMint) && t.fromAmount > 0 && t.priceFromUsd > 0) return { ...base, mint: t.fromMint, side: "sell", tokens: t.fromAmount, priceUsd: t.priceFromUsd };
  if (!quoteMints.has(t.toMint) && t.toAmount > 0 && t.priceToUsd > 0) return { ...base, mint: t.toMint, side: "buy", tokens: t.toAmount, priceUsd: t.priceToUsd };
  return null;
}

/**
 * What a swap paid against the market, in bps. Positive is a cost: a sell under the market price
 * or a buy over it. Negative means the swap did better than the other trades that minute.
 */
export function executionCostBps(side: "buy" | "sell", fillPriceUsd: number, marketPriceUsd: number): number {
  return side === "sell" ? (1 - fillPriceUsd / marketPriceUsd) * 10_000 : (fillPriceUsd / marketPriceUsd - 1) * 10_000;
}

/** The market price for a swap: VWAP of other traders in the same pool and window, or null. */
export function marketPriceFor(trades: PoolTrade[], wallet: string): { priceUsd: number; tradeCount: number } | null {
  const others = trades.filter((t) => t.trader !== wallet);
  const v = vwap(others);
  return v === null ? null : { priceUsd: v, tradeCount: others.length };
}

export type ExecutionRow = SwapLeg & {
  symbol: string;
  marketPriceUsd: number;
  windowSeconds: number;
  tradeCount: number;
  costBps: number;
  costUsd: number;
  /**
   * Transfer tax the token charges on this swap, in bps and USD. Kept apart from the cost:
   * Coingecko prices every swap at the pool, so the tax is not in the market comparison.
   */
  taxBps?: number;
  taxUsd?: number;
  values: Sourced<unknown>[];
};

export type ExecutionTotals = {
  swaps: number;
  priced: number;
  volumeUsd: number;
  costUsd: number;
  /** Transfer tax paid across the priced swaps. Zero when no token charges one. */
  taxUsd: number;
  medianCostBps: number | null;
  worst: { txHash: string; symbol: string; costUsd: number; costBps: number } | null;
};

export type TokenLeak = { mint: string; symbol: string; swaps: number; volumeUsd: number; costUsd: number; costBps: number; taxUsd: number; taxBps: number };

/** Totals over the priced swaps, and the tokens that cost the most, worst first. */
export function summarizeExecution(rows: ExecutionRow[], unpriced: number): { totals: ExecutionTotals; byToken: TokenLeak[] } {
  const volumeUsd = rows.reduce((a, r) => a + r.volumeUsd, 0);
  const costUsd = rows.reduce((a, r) => a + r.costUsd, 0);
  const sorted = rows.map((r) => r.costBps).sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const medianCostBps = sorted.length === 0 ? null : sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  const worstRow = rows.reduce<ExecutionRow | null>((w, r) => (!w || r.costUsd > w.costUsd ? r : w), null);
  const by = new Map<string, TokenLeak>();
  for (const r of rows) {
    const t = by.get(r.mint) ?? { mint: r.mint, symbol: r.symbol, swaps: 0, volumeUsd: 0, costUsd: 0, costBps: 0, taxUsd: 0, taxBps: 0 };
    t.swaps++;
    t.volumeUsd += r.volumeUsd;
    t.costUsd += r.costUsd;
    t.taxUsd += r.taxUsd ?? 0;
    by.set(r.mint, t);
  }
  const byToken = [...by.values()].map((t) => ({ ...t, costBps: t.volumeUsd > 0 ? (t.costUsd / t.volumeUsd) * 10_000 : 0, taxBps: t.volumeUsd > 0 ? (t.taxUsd / t.volumeUsd) * 10_000 : 0 })).sort((a, b) => b.costUsd - a.costUsd);
  return {
    totals: {
      swaps: rows.length + unpriced,
      priced: rows.length,
      volumeUsd,
      costUsd,
      taxUsd: rows.reduce((a, r) => a + (r.taxUsd ?? 0), 0),
      medianCostBps,
      worst: worstRow && worstRow.costUsd > 0 ? { txHash: worstRow.txHash, symbol: worstRow.symbol, costUsd: worstRow.costUsd, costBps: worstRow.costBps } : null,
    },
    byToken,
  };
}
