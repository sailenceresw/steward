import { describe, expect, it } from "vitest";
import { jupiterSwap, quoteFromJupiter } from "./jupiter";

describe("Jupiter Swap API v2", () => {
  it("reads USDC out of an /order quote", () => {
    const quote = quoteFromJupiter({ outAmount: "2500000", router: "metis" }, 1000);
    expect(quote?.outUsd).toBe(2.5);
  });

  it("asks /order for an unsigned transaction and does not post it anywhere", async () => {
    const calls: string[] = [];
    const tx = Buffer.from("steward-jupiter-order-transaction").toString("base64");
    const result = await jupiterSwap({
      quoteUrl: "https://api.jup.ag/swap/v2/order",
      swapUrl: "https://api.jup.ag/swap/v2/execute",
      apiKey: "",
      mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
      decimals: 5,
      tokens: 1_000_000,
      user: "Holder1111111111111111111111111111111111111",
      fetch: async (url, init) => {
        calls.push(`${init?.method ?? "GET"} ${url}`);
        return {
          status: 200,
          body: { outAmount: "1500000", transaction: tx, requestId: "req-1", router: "metis" },
        };
      },
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain("/swap/v2/order");
    expect(calls[0]).toContain("taker=");
    expect(calls[0]?.startsWith("GET")).toBe(true);
    expect(result?.transaction).toBe(tx);
    expect(result?.router).toBe("metis");
    expect(result?.outUsd).toBe(1.5);
  });
});
