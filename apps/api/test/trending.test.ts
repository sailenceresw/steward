import { describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import type { FetchLike } from "../src/coingecko";
import { readEnv } from "../src/env";
import { memoryStore } from "../src/store";
import { mapTrending } from "../src/trending";

const SOL = "So11111111111111111111111111111111111111112";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const TWO = "7jHGjfwer6d7eMjvPuHJdxpRxsQk7TDZ7BxVyHEFpump";
const BONK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";

function pool(address: string, name: string, base: string, quote: string, price: string, extra: Record<string, unknown> = {}) {
  return {
    id: `solana_${address}`,
    type: "pool",
    attributes: {
      address,
      name,
      base_token_price_usd: price,
      price_change_percentage: { h1: "1.5", h24: "-12.25" },
      reserve_in_usd: "67878.12",
      volume_usd: { h24: "2464032.5" },
      ...extra,
    },
    relationships: {
      base_token: { data: { id: `solana_${base}`, type: "token" } },
      quote_token: { data: { id: `solana_${quote}`, type: "token" } },
      dex: { data: { id: "pumpswap", type: "dex" } },
    },
  };
}

// Shapes from CoinGecko on-chain trending pools with include=base_token, 9 Dec 2026.
const BODY = {
  data: [
    pool("PoolTwo", "TWO / SOL", TWO, SOL, "0.000729136"),
    pool("PoolSolUsdc", "SOL / USDC", SOL, USDC, "131.2"),
    pool("PoolTwoUsdc", "TWO / USDC", TWO, USDC, "0.00073"),
    pool("PoolBonk", "Bonk / SOL", BONK, SOL, "0.0000019051", { price_change_percentage: {}, reserve_in_usd: null }),
    pool("PoolDead", "DEAD / SOL", "Dead111111111111111111111111111111111111111", SOL, "0"),
  ],
  included: [
    { id: `solana_${TWO}`, type: "token", attributes: { address: TWO, name: "TwoStrangers", symbol: "TWO" } },
    { id: `solana_${SOL}`, type: "token", attributes: { address: SOL, name: "Wrapped SOL", symbol: "SOL" } },
  ],
};

describe("trending pools", () => {
  it("lists each token once, leaves out SOL and stablecoin bases, and keeps CoinGecko's order", () => {
    const rows = mapTrending(BODY);
    expect(rows.map((r) => r.mint)).toEqual([TWO, BONK]);
    expect(rows[0]).toEqual({
      mint: TWO,
      symbol: "TWO",
      name: "TwoStrangers",
      pool: "PoolTwo",
      dex: "pumpswap",
      priceUsd: 0.000729136,
      change1hPct: 1.5,
      change24hPct: -12.25,
      reserveUsd: 67878.12,
      volumeH24Usd: 2464032.5,
    });
  });

  it("takes the symbol from the pool name when the token is not included, and leaves missing numbers null", () => {
    const bonk = mapTrending(BODY)[1]!;
    expect(bonk.symbol).toBe("Bonk");
    expect(bonk.change1hPct).toBeNull();
    expect(bonk.reserveUsd).toBeNull();
  });

  it("serves one cached list with attribution, so a second phone costs no CoinGecko call", async () => {
    let calls = 0;
    const fetch: FetchLike = async (url) => {
      calls++;
      expect(url).toContain("/onchain/networks/solana/trending_pools");
      expect(url).toContain("include=base_token");
      return { status: 200, body: BODY };
    };
    const app = createApp({ env: { ...readEnv({}), apiKey: "test-key", pollMs: 0 }, store: memoryStore(), fetch });
    const first = await (await app.handle(new Request("http://pocket.test/v1/trending"))).json();
    const second = await (await app.handle(new Request("http://pocket.test/v1/trending?wallet=x"))).json();
    expect(first.attribution).toBe("Data by Coingecko API");
    expect(first.source).toBe("coingecko");
    expect(first.rows).toHaveLength(2);
    expect(second.rows).toEqual(first.rows);
    expect(calls).toBe(1);
  });

  it("says the key is missing instead of inventing a list", async () => {
    const app = createApp({ env: { ...readEnv({}), apiKey: "", pollMs: 0 }, store: memoryStore(), fetch: async () => ({ status: 500, body: null }) });
    const body = await (await app.handle(new Request("http://pocket.test/v1/trending"))).json();
    expect(body.rows).toEqual([]);
    expect(body.note).toMatch(/COINGECKO_API_KEY/);
  });
});
