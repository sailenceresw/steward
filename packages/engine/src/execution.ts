import {
  derive,
  effectiveTaxBps,
  executionCostBps,
  marketPriceFor,
  summarizeExecution,
  swapLeg,
  type ExecutionRow,
  type ExecutionTotals,
  type Source,
  type Sourced,
  type SwapLeg,
  type TokenLeak,
  type TransferFee,
} from "@steward/core";
import { getAdapters, mapLimit, NATIVE_SOL, STABLE_MINTS, WSOL_MINT } from "@steward/adapters";

const DAY = 86_400_000;
const SETTLE_MS = 3 * 60_000;
const MAX_PAGES = 5;
const QUOTE_MINTS = new Set([...STABLE_MINTS, WSOL_MINT, NATIVE_SOL]);
/** Benchmark windows around a swap, in seconds before it. Each ends a minute after the swap. */
const WINDOWS = [120, 900];

export type ExecutionReport = {
  wallet: string;
  from: string;
  to: string;
  builtAt: string;
  rows: ExecutionRow[];
  /** Swaps with no other trades in the pool nearby, so no market price to compare with. */
  unpriced: Array<SwapLeg & { symbol: string; reason: string }>;
  /** Smaller long-tail swaps in the window that were not checked. */
  notChecked: number;
  /** True when the wallet traded so much that the pages read end before the 30 days do; `from` is then the oldest trade read. */
  truncated: boolean;
  tradesRead: number;
  totals: ExecutionTotals;
  byToken: TokenLeak[];
  sources: Source[];
};

const cache = new Map<string, { at: number; report: ExecutionReport }>();
const CACHE_MS = 10 * 60_000;

/**
 * Scores a wallet's largest recent swaps against the market. For each swap that buys or sells a long-tail
 * token, the market price is the volume-weighted price of everyone else's trades in the same pool
 * from two minutes before to one minute after it, widened to fifteen minutes when that is empty.
 */
export async function buildExecutionReport(wallet: string, opts: { days?: number; limit?: number } = {}): Promise<ExecutionReport> {
  const days = Math.min(30, Math.max(1, opts.days ?? 30));
  const limit = Math.min(80, Math.max(1, opts.limit ?? 50));
  const key = `${wallet}:${days}:${limit}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.report;

  const a = getAdapters();
  // Coingecko indexes trades a minute or two late, so the window ends three minutes ago and every
  // swap in it has a complete market window around it.
  const builtMs = Date.now();
  const at = new Date(builtMs).toISOString();
  const toMs = builtMs - SETTLE_MS;
  const fromMs = toMs - days * DAY;
  const trades = await a.coingecko.walletTrades(wallet, fromMs, toMs, MAX_PAGES);
  // A busy wallet fills every page long before 30 days; then the trades read cover less, and the report says so.
  const truncated = trades.more && trades.value.length > 0;
  const coveredFromMs = truncated ? Math.min(...trades.value.map((t) => t.ts * 1000)) : fromMs;
  const legs = trades.value.map((t) => swapLeg(t, QUOTE_MINTS)).filter((l): l is SwapLeg => !!l && l.volumeUsd > 0);
  // The largest swaps are where the dollars leak, so those are the ones checked.
  const checked = [...legs].sort((x, y) => y.volumeUsd - x.volumeUsd).slice(0, limit);

  const symbols = new Map<string, string>();
  const taxes = new Map<string, Sourced<TransferFee>>();
  await mapLimit([...new Set(checked.map((l) => l.mint))], 4, async (mint) => {
    const [info, fee] = await Promise.all([a.coingecko.tokenInfo(mint).catch(() => null), Promise.resolve().then(() => a.solana.transferFee(mint)).catch(() => null)]);
    symbols.set(mint, info?.symbol && info.symbol !== "?" ? info.symbol : `${mint.slice(0, 4)}…`);
    if (fee) taxes.set(mint, fee);
  });

  const sources: Source[] = [trades.source];
  const results = await mapLimit(checked, 4, async (leg) => {
    const symbol = symbols.get(leg.mint) ?? leg.mint.slice(0, 4);
    const fill = derive("swap.price", leg.priceUsd, [trades], at, { unit: "price", label: `${symbol} ${leg.side} price`, key: leg.txHash + leg.pool });
    for (const w of WINDOWS) {
      const end = Math.min(leg.ts * 1000 + 60_000, Date.now());
      const pool = await a.coingecko.poolTradesRange(leg.pool, leg.mint, leg.ts * 1000 - w * 1000, end).catch(() => null);
      if (!pool) continue;
      const m = marketPriceFor(pool.value, wallet);
      if (!m) continue;
      sources.push(pool.source);
      const costBps = executionCostBps(leg.side, leg.priceUsd, m.priceUsd);
      const k = leg.txHash + leg.pool;
      const market = derive("vwap.others", m.priceUsd, [pool], at, { unit: "price", label: `Market price, other trades in ${w <= 120 ? "the same minute" : "15 minutes"}`, key: k });
      const bps = derive("executionCostBps", costBps, [fill, market], at, { unit: "bps", label: "Cost against the market", key: k });
      const usd = derive("executionCostUsd", (costBps / 10_000) * leg.volumeUsd, [bps, trades], at, { unit: "usd", label: "Cost in dollars", key: k });
      const values: Sourced<unknown>[] = [fill, market, bps, usd];
      // The token's own transfer tax, charged on top of whatever the swap paid the market.
      const fee = taxes.get(leg.mint);
      const taxBps = fee ? effectiveTaxBps(leg.tokens, fee.value) : 0;
      const taxUsd = (taxBps / 10_000) * leg.volumeUsd;
      if (fee && taxBps > 0) values.push(derive("transferTaxUsd", taxUsd, [fee, trades], at, { unit: "usd", label: `Transfer tax (${fee.value.bps / 100}%)`, key: k }));
      return { row: { ...leg, symbol, marketPriceUsd: m.priceUsd, windowSeconds: w, tradeCount: m.tradeCount, costBps, costUsd: usd.value, taxBps, taxUsd, values } as ExecutionRow };
    }
    return { unpriced: { ...leg, symbol, reason: "no other trades in this pool within 15 minutes" } };
  });

  const rows = results.flatMap((r) => ("row" in r && r.row ? [r.row] : []));
  const unpriced = results.flatMap((r) => ("unpriced" in r && r.unpriced ? [r.unpriced] : []));
  const { totals, byToken } = summarizeExecution(rows, unpriced.length);
  const report: ExecutionReport = {
    wallet,
    from: new Date(coveredFromMs).toISOString(),
    to: new Date(toMs).toISOString(),
    truncated,
    tradesRead: trades.value.length,
    builtAt: at,
    rows,
    unpriced,
    notChecked: legs.length - checked.length,
    totals,
    byToken,
    sources: [...new Map(sources.map((s) => [`${s.endpoint}?${JSON.stringify(s.params)}`, s])).values()].slice(0, 80),
  };
  cache.set(key, { at: Date.now(), report });
  return report;
}
