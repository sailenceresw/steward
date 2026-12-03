import { describe, expect, it } from "vitest";
import { executionCostBps, marketPriceFor, summarizeExecution, swapLeg, type ExecutionRow, type PoolTrade, type WalletTrade } from "../src";

const QUOTE = new Set(["USDC", "SOL"]);
const trade = (o: Partial<WalletTrade>): WalletTrade => ({ ts: 1, txHash: "T", pool: "P", dex: "raydium", fromMint: "X", toMint: "USDC", fromAmount: 100, toAmount: 90, priceFromUsd: 0.9, priceToUsd: 1, volumeUsd: 90, ...o });

describe("execution quality", () => {
  it("finds the long-tail side of a swap and drops quote-to-quote trades", () => {
    expect(swapLeg(trade({}), QUOTE)).toMatchObject({ mint: "X", side: "sell", tokens: 100, priceUsd: 0.9 });
    expect(swapLeg(trade({ fromMint: "SOL", toMint: "X", toAmount: 50, priceToUsd: 2, priceFromUsd: 150 }), QUOTE)).toMatchObject({ mint: "X", side: "buy", tokens: 50, priceUsd: 2 });
    expect(swapLeg(trade({ fromMint: "SOL", toMint: "USDC" }), QUOTE)).toBeNull();
  });

  it("counts a sell under the market and a buy over it as a cost", () => {
    expect(executionCostBps("sell", 0.98, 1)).toBeCloseTo(200);
    expect(executionCostBps("buy", 1.02, 1)).toBeCloseTo(200);
    expect(executionCostBps("sell", 1.01, 1)).toBeCloseTo(-100);
  });

  it("prices the market from other traders only", () => {
    const t = (trader: string, price: number, usd: number): PoolTrade => ({ ts: 1, kind: "sell", tokenPriceUsd: price, tokenAmount: usd / price, volumeUsd: usd, trader });
    expect(marketPriceFor([t("ME", 0.5, 1000), t("A", 1, 100), t("B", 1, 100)], "ME")).toEqual({ priceUsd: 1, tradeCount: 2 });
    expect(marketPriceFor([t("ME", 0.5, 1000)], "ME")).toBeNull();
  });

  it("totals the priced swaps, finds the median and the worst, and ranks tokens by dollars lost", () => {
    const row = (mint: string, costBps: number, volumeUsd: number, txHash: string) => ({ mint, symbol: mint, costBps, volumeUsd, costUsd: (costBps / 10_000) * volumeUsd, txHash }) as ExecutionRow;
    const { totals, byToken } = summarizeExecution([row("A", 100, 1000, "t1"), row("A", 300, 1000, "t2"), row("B", -50, 2000, "t3")], 2);
    expect(totals).toMatchObject({ swaps: 5, priced: 3, volumeUsd: 4000, costUsd: 30, medianCostBps: 100 });
    expect(totals.worst).toEqual({ txHash: "t2", symbol: "A", costUsd: 30, costBps: 300 });
    expect(byToken.map((t) => [t.mint, t.costUsd, t.costBps])).toEqual([["A", 40, 200], ["B", -10, -50]]);
  });

  it("keeps a token's transfer tax apart from execution cost, in totals and per token", () => {
    const row = (mint: string, costBps: number, volumeUsd: number, taxBps: number) =>
      ({ mint, symbol: mint, costBps, volumeUsd, costUsd: (costBps / 10_000) * volumeUsd, taxBps, taxUsd: (taxBps / 10_000) * volumeUsd, txHash: mint }) as ExecutionRow;
    const { totals, byToken } = summarizeExecution([row("Z", 50, 1000, 300), row("A", 100, 1000, 0)], 0);
    expect(totals.costUsd).toBeCloseTo(15);
    expect(totals.taxUsd).toBeCloseTo(30);
    expect(byToken.find((t) => t.mint === "Z")).toMatchObject({ taxUsd: 30, taxBps: 300 });
    expect(byToken.find((t) => t.mint === "A")).toMatchObject({ taxUsd: 0, taxBps: 0 });
  });
});
