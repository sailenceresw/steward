import { beforeEach, describe, expect, it } from "vitest";
import { makeSource, sourced, type PoolTrade, type WalletTrade } from "@steward/core";
import { loadConfig, USDC_MINT, WSOL_MINT, type Adapters } from "@steward/adapters";
import { buildExecutionReport } from "../src/execution";

const W = "9nXDunV8eNvYSVys7JSBkm2hz9Q79Q3EYeko19srVeMC";
const at = new Date().toISOString();
const src = makeSource("coingecko", "/test", {}, at);
const now = Math.floor(Date.now() / 1000);

function setup(trades: WalletTrade[], pools: Record<string, PoolTrade[]>, more = false) {
  const calls = { pool: 0 };
  (globalThis as any).__stewardAdapters = {
    config: { ...loadConfig(), anthropicApiKey: null },
    coingecko: {
      walletTrades: async () => ({ ...sourced(trades, src, "data", { label: "Wallet DEX trades" }), more }),
      tokenInfo: async (mint: string) => ({ symbol: mint === "THIN" ? "THIN" : "?" }),
      poolTradesRange: async (pool: string) => {
        calls.pool++;
        return sourced(pools[pool] ?? [], src, "data", { label: "Pool trades" });
      },
    },
  } as unknown as Adapters;
  return calls;
}

const trade = (o: Partial<WalletTrade>): WalletTrade => ({
  ts: now - 3600,
  txHash: "T",
  pool: "P1",
  dex: "raydium",
  fromMint: "THIN",
  toMint: USDC_MINT,
  fromAmount: 1000,
  toAmount: 950,
  priceFromUsd: 0.95,
  priceToUsd: 1,
  volumeUsd: 950,
  ...o,
});
const other = (trader: string, price: number, usd: number): PoolTrade => ({ ts: now - 3600, kind: "sell", tokenPriceUsd: price, tokenAmount: usd / price, volumeUsd: usd, trader });

describe("execution report", () => {
  beforeEach(() => {
    delete (globalThis as any).__stewardAdapters;
  });

  it("prices each long-tail swap against other traders, skips quote swaps, and lists empty pools as unpriced", async () => {
    setup(
      [
        trade({ txHash: "SELL" }),
        trade({ txHash: "BUY", pool: "P2", fromMint: WSOL_MINT, toMint: "BONKISH", fromAmount: 1, toAmount: 100, priceFromUsd: 150, priceToUsd: 1.5, volumeUsd: 150 }),
        trade({ txHash: "QUOTE", fromMint: WSOL_MINT, toMint: USDC_MINT }),
        trade({ txHash: "EMPTY", pool: "P3", volumeUsd: 10 }),
      ],
      { P1: [other(W, 0.5, 5000), other("A", 1, 100)], P2: [other("B", 1.48, 300)] },
    );
    const r = await buildExecutionReport(W, { limit: 10 });
    expect(r.rows.map((x) => x.txHash).sort()).toEqual(["BUY", "SELL"]);
    const sell = r.rows.find((x) => x.txHash === "SELL")!;
    // The wallet's own trade in the pool is not the market.
    expect(sell.marketPriceUsd).toBe(1);
    expect(sell.costBps).toBeCloseTo(500);
    expect(sell.costUsd).toBeCloseTo(47.5);
    expect(sell.symbol).toBe("THIN");
    expect(sell.values.map((v) => v.label)).toEqual(["THIN sell price", "Market price, other trades in the same minute", "Cost against the market", "Cost in dollars"]);
    expect(r.unpriced.map((u) => u.txHash)).toEqual(["EMPTY"]);
    expect(r.totals.swaps).toBe(3);
    expect(r.totals.worst?.txHash).toBe("SELL");
    expect(r.byToken[0].mint).toBe("THIN");
  });

  it("checks the largest swaps first and counts the rest as not checked", async () => {
    setup(
      [10, 500, 50].map((v, i) => trade({ txHash: `T${i}`, volumeUsd: v })),
      { P1: [other("A", 0.95, 100)] },
    );
    const r = await buildExecutionReport("OtherWa11et1111111111111111111111111111111", { limit: 2 });
    expect(r.rows.map((x) => x.txHash).sort()).toEqual(["T1", "T2"]);
    expect(r.notChecked).toBe(1);
  });
});

describe("execution report window", () => {
  it("reports the window the trades actually cover when a busy wallet fills every page", async () => {
    setup([trade({ txHash: "NEW", ts: now - 600 }), trade({ txHash: "OLD", ts: now - 900 })], { P1: [other("A", 0.95, 100)] }, true);
    const r = await buildExecutionReport("BusyWa11et111111111111111111111111111111111");
    expect(r.truncated).toBe(true);
    expect(r.from).toBe(new Date((now - 900) * 1000).toISOString());
    expect(r.tradesRead).toBe(2);
  });
});
