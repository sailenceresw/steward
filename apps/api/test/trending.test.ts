import { describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import type { FetchLike } from "../src/coingecko";
import { readEnv } from "../src/env";
import { memoryStore } from "../src/store";
import { coinIds, isStablecoin, mapTop, mapTrending, TOP_SKIP_CATEGORIES } from "../src/trending";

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

// Shapes from CoinGecko /coins/markets?category=solana-ecosystem, 9 Dec 2026.
const coin = (id: string, symbol: string, price: number, rank: number | null, cap: number) => ({
  id,
  symbol,
  name: id,
  current_price: price,
  market_cap: cap,
  market_cap_rank: rank,
  total_volume: cap / 10,
  price_change_percentage_1h_in_currency: 0.4,
  price_change_percentage_24h_in_currency: -3.2,
});
const MARKETS = [
  coin("tether", "usdt", 0.99991, 3, 171877778162),
  coin("usd-coin", "usdc", 0.999938, 4, 69693346811),
  coin("solana", "sol", 62.18, 7, 36928524257),
  coin("usds", "usds", 0.999905, 14, 7038021411),
  coin("wrapped-bitcoin", "wbtc", 50366, null, 5917026996),
  coin("ondo-us-dollar-yield", "usdy", 1.16, 33, 2359613778),
  coin("no-solana-mint", "nsm", 3, 40, 2000000000),
  coin("official-trump", "trump", 0.757092, 131, 230056154),
  coin("bonk", "bonk", 0.0000019, 160, 167135213),
];
const MINTS = new Map([
  ["tether", "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB"],
  ["usd-coin", USDC],
  ["wrapped-solana", SOL],
  ["usds", "USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA"],
  ["wrapped-bitcoin", "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh"],
  ["ondo-us-dollar-yield", "A1KLoBrKBde8Ty9qtNQUtq3C2ortoC3u7twggz7sEto6"],
  ["official-trump", "6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN"],
  ["bonk", BONK],
]);

describe("top Solana tokens", () => {
  it("keeps CoinGecko's market cap order and leaves out stablecoins, SOL and coins with no Solana mint", () => {
    const rows = mapTop(MARKETS, MINTS);
    expect(rows.map((r) => r.symbol)).toEqual(["WBTC", "TRUMP", "BONK"]);
    expect(rows[1]).toEqual({
      mint: "6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN",
      symbol: "TRUMP",
      name: "official-trump",
      pool: "",
      dex: "",
      priceUsd: 0.757092,
      change1hPct: 0.4,
      change24hPct: -3.2,
      reserveUsd: null,
      volumeH24Usd: 23005615.4,
      rank: 131,
      marketCapUsd: 230056154,
    });
    expect(rows[0]!.rank).toBeNull();
  });

  it("leaves out coins in the skip categories, such as wrapped BTC", () => {
    const skip = coinIds([[{ id: "wrapped-bitcoin" }], { error: "rate limited" }, null]);
    expect([...skip]).toEqual(["wrapped-bitcoin"]);
    expect(mapTop(MARKETS, MINTS, skip).map((r) => r.symbol)).toEqual(["TRUMP", "BONK"]);
  });

  it("calls a coin a stablecoin when it trades near $1 or says usd", () => {
    expect(isStablecoin({ current_price: 0.9991, symbol: "usdg" })).toBe(true);
    expect(isStablecoin({ current_price: 1.16, symbol: "usdy" })).toBe(true);
    expect(isStablecoin({ current_price: 0.0000019, symbol: "bonk" })).toBe(false);
    expect(mapTop({ error: "rate limited" }, MINTS)).toEqual([]);
  });

  it("serves the ranked list page by page until CoinGecko runs out", async () => {
    const full = Array.from({ length: 100 }, (_, i) => ({ id: `c${i}`, symbol: `c${i}`, name: `Coin ${i}`, current_price: 5, market_cap: 1000 - i, market_cap_rank: i + 1 }));
    const fetch: FetchLike = async (url) => {
      if (url.includes("/coins/list")) return { status: 200, body: [...full, { id: "last" }].map(({ id }) => ({ id, platforms: { solana: `mint-${id}` } })) };
      if (url.includes("category=solana-ecosystem")) return { status: 200, body: new URL(url).searchParams.get("page") === "1" ? full : [{ ...full[0], id: "last" }] };
      return { status: 200, body: [] };
    };
    const app = createApp({ env: { ...readEnv({}), apiKey: "test-key", pollMs: 0 }, store: memoryStore(), fetch });
    const get = async (path: string) => {
      const res = await app.handle(new Request(`http://pocket.test${path}`));
      return { status: res.status, body: await res.json() };
    };
    const one = (await get("/v1/all?page=1")).body;
    expect([one.rows.length, one.more, one.rows[0].mint]).toEqual([100, true, "mint-c0"]);
    const two = (await get("/v1/all?page=2")).body;
    expect([two.rows.length, two.more]).toEqual([1, false]);
    for (const bad of ["0", "1.5", "x", "101"]) expect((await get(`/v1/all?page=${bad}`)).status).toBe(400);
  });

  it("searches every Solana pool and puts a copied name with no trades last", async () => {
    const asked: string[] = [];
    const pool = (mint: string, reserve: string, volume: string) => ({
      attributes: { address: `pool-${mint}`, name: "POPCAT / SOL", base_token_price_usd: "0.02", reserve_in_usd: reserve, volume_usd: { h24: volume } },
      relationships: { base_token: { data: { id: `solana_${mint}` } }, dex: { data: { id: "raydium" } } },
    });
    const fetch: FetchLike = async (url) => {
      asked.push(new URL(url).searchParams.get("query") ?? "");
      return { status: 200, body: { data: [pool("Fake", "209725452", "31"), pool("Real", "1848616", "82220"), pool("Real", "7747", "190")], included: [] } };
    };
    const app = createApp({ env: { ...readEnv({}), apiKey: "test-key", pollMs: 0 }, store: memoryStore(), fetch });
    const search = async (q: string) => app.handle(new Request(`http://pocket.test/v1/search?q=${encodeURIComponent(q)}`));
    expect((await (await search("PopCat ")).json()).rows.map((r: { mint: string }) => r.mint)).toEqual(["Real", "Fake"]);
    await search("popcat");
    // The same name in other letters is one request. An address keeps its case.
    expect(asked).toEqual(["popcat"]);
    await search("DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263");
    expect(asked[1]).toBe("DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263");
    expect((await search("p")).status).toBe(400);
  });

  it("serves one cached list, mapping coins to mints and dropping the skip categories", async () => {
    const calls: string[] = [];
    const fetch: FetchLike = async (url) => {
      calls.push(url);
      if (url.includes("/coins/markets")) {
        expect(url).toContain("order=market_cap_desc");
        if (url.includes("category=solana-ecosystem")) return { status: 200, body: MARKETS };
        if (url.includes("category=wrapped-tokens")) return { status: 200, body: [{ id: "wrapped-bitcoin" }] };
        // One category failing must not take the list down; it is tried again on the next request.
        if (url.includes("category=lp-tokens")) return { status: 500, body: { error: "boom" } };
        return { status: 200, body: [] };
      }
      if (url.includes("/coins/list")) return { status: 200, body: [...MINTS].map(([id, mint]) => ({ id, platforms: { solana: mint } })) };
      throw new Error(`unexpected ${url}`);
    };
    const app = createApp({ env: { ...readEnv({}), apiKey: "test-key", pollMs: 0 }, store: memoryStore(), fetch });
    const first = await (await app.handle(new Request("http://pocket.test/v1/top"))).json();
    const second = await (await app.handle(new Request("http://pocket.test/v1/top"))).json();
    expect(first.attribution).toBe("Data by Coingecko API");
    expect(first.rows.map((r: { symbol: string }) => r.symbol)).toEqual(["TRUMP", "BONK"]);
    expect(second.rows).toEqual(first.rows);
    // The ranked list, the platform list and each skip category once; then only the failed category again.
    expect(calls).toHaveLength(2 + TOP_SKIP_CATEGORIES.length + 1);
    expect(calls.at(-1)).toContain("category=lp-tokens");
  });
});
