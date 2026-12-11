import { describe, expect, it } from "vitest";
import { createApp } from "./app";
import type { FetchLike } from "./coingecko";
import { readEnv } from "./env";
import { memoryStore } from "./store";
import { largestTradeUsd, launchStage, mapPools } from "./coingecko";
import { indexSolanaPlatforms, nativeSol, parseTokenAccounts, SolanaCoinIndex, unpriced } from "./tokens";

const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const JUP = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const BONK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const WIF = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";
const PYUSD = "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo";
const ILLIQUID = "11111111111111111111111111111111iLLiqid";
const UNKNOWN = "11111111111111111111111111111111unknown";
const WALLET = "51yZyDSnec4xnUv7XLRVYcDyV4x3wUtzrDcRaYbmQU5j";

function account(mint: string, ui: string, decimals: number) {
  return { account: { data: { parsed: { info: { mint, tokenAmount: { uiAmountString: ui, decimals, amount: "1" } } } } } };
}

describe("pool choice", () => {
  it("picks the deepest pool and keeps the 1h and 24h price changes", () => {
    const mint = "Mint111111111111111111111111111111111111";
    const pools = mapPools(
      {
        data: [
          {
            attributes: {
              address: "busy",
              name: "BUSY",
              reserve_in_usd: "1000",
              volume_usd: { h1: "5000", h24: "90000" },
              base_token_price_usd: "1",
              price_change_percentage: { h1: "-3", h24: "4" },
            },
            relationships: { base_token: { data: { id: `solana_${mint}` } }, dex: { data: { id: "raydium" } } },
          },
          {
            attributes: {
              address: "deep",
              name: "DEEP",
              reserve_in_usd: "50000",
              volume_usd: { h1: "10", h24: "100" },
              base_token_price_usd: "2",
              price_change_percentage: { h1: "-8", h24: "-22" },
            },
            relationships: { base_token: { data: { id: `solana_${mint}` } }, dex: { data: { id: "orca" } } },
          },
        ],
      },
      mint,
    );
    expect(pools[0]?.address).toBe("deep");
    expect(pools[0]?.change1hPct).toBe(-8);
    expect(pools[0]?.change24hPct).toBe(-22);
    expect(pools[1]?.address).toBe("busy");
  });

  it("skips a spoofed pool whose reserve no trading backs up", () => {
    // Shapes from GeckoTerminal's SOL pool list on 9 Dec 2026.
    const mint = "So11111111111111111111111111111111111111112";
    const pool = (address: string, name: string, reserve: number, h1: number, h24: number) => ({
      attributes: {
        address,
        name,
        reserve_in_usd: String(reserve),
        volume_usd: { h1: String(h1), h24: String(h24) },
        quote_token_price_usd: "62.5",
        base_token_price_usd: "62.5",
      },
      relationships: { base_token: { data: { id: `solana_${mint}` } }, dex: { data: { id: "raydium" } } },
    });
    const pools = mapPools(
      {
        data: [
          pool("spoof", "MONERO / SOL", 1_987_928_779, 20, 3_215_254),
          pool("spoof2", "ETCHY / SOL", 130_980_156, 12_710, 2_238_887),
          pool("real", "SOL / USDC", 14_865_401, 3_998_102, 74_653_998),
        ],
      },
      mint,
    );
    expect(pools[0]?.address).toBe("real");
  });

  it("skips a wash-traded pool where the token is only the quote side", () => {
    // Later on 9 Dec the MONERO / SOL pools traded enough to pass the turnover cap.
    const mint = "So11111111111111111111111111111111111111112";
    const pool = (address: string, name: string, base: string, reserve: number, h1: number, h24: number) => ({
      attributes: {
        address,
        name,
        reserve_in_usd: String(reserve),
        volume_usd: { h1: String(h1), h24: String(h24) },
        quote_token_price_usd: "62.5",
        base_token_price_usd: "62.5",
      },
      relationships: { base_token: { data: { id: `solana_${base}` } }, dex: { data: { id: "raydium-clmm" } } },
    });
    const pools = mapPools(
      {
        data: [
          pool("spoof", "MONERO / SOL", "MoNeRoFake111", 1_967_659_493, 37_506, 2_155_723),
          pool("real", "SOL / USDC", mint, 14_770_000, 3_257_000, 74_400_000),
        ],
      },
      mint,
    );
    expect(pools.map((p) => p.address)).toEqual(["real", "spoof"]);
  });

  it("keeps the main pool through an hour with no trades", () => {
    // Shapes from GeckoTerminal on 9 Dec 2026, when the phone showed BOME clearing $120 of $2,500.
    const pool = (mint: string, address: string, name: string, reserve: number, h1: number, h24: number) => ({
      attributes: { address, name, reserve_in_usd: String(reserve), volume_usd: { h1: String(h1), h24: String(h24) }, base_token_price_usd: "0.001" },
      relationships: { base_token: { data: { id: `solana_${mint}` } }, dex: { data: { id: "raydium" } } },
    });
    const bome = "ukHH6c7mMyiWCf1b9pnWe25TSpkDDt3H5pQZgZ74J82";
    const bomePools = mapPools({ data: [pool(bome, "tiny", "BOME / WX", 252, 0, 5), pool(bome, "main", "BOME / SOL", 8_380_376, 0, 482_717)] }, bome);
    expect(bomePools[0]?.address).toBe("main");
    const wif = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";
    const wifPools = mapPools({ data: [pool(wif, "small", "$WIF / SOL", 83_951, 2_349, 85_277), pool(wif, "main", "$WIF / SOL", 3_371_015, 0, 252_167)] }, wif);
    expect(wifPools[0]?.address).toBe("main");
  });
});

describe("token coverage", () => {
  it("indexes listed Solana mints and leaves unknown ones out", async () => {
    const index = new SolanaCoinIndex();
    const map = indexSolanaPlatforms([
      { id: "solana", platforms: { solana: "So11111111111111111111111111111111111111112" } },
      { id: "usd-coin", platforms: { solana: USDC, ethereum: "0xabc" } },
      { id: "no-solana", platforms: { ethereum: "0xdef" } },
      { id: "", platforms: { solana: BONK } },
    ]);
    expect(map.get(USDC)).toBe("usd-coin");
    expect(map.has(BONK)).toBe(false);
    const id = await index.coinId(USDC, async () => map);
    expect(id).toBe("usd-coin");
    expect(await index.coinId("missing", async () => map)).toBeNull();
  });

  it("reads SPL, Token-2022 and native SOL, and does not invent a price", () => {
    const spl = parseTokenAccounts({ value: [account(USDC, "25", 6), account(BONK, "0", 5)] }, "spl");
    expect(spl.map((h) => h.mint)).toEqual([USDC]);
    const ext = parseTokenAccounts({ value: [account(PYUSD, "3", 6)] }, "token-2022");
    expect(ext[0]?.program).toBe("token-2022");
    expect(nativeSol(2_000_000_000)?.balance).toBe(2);
    expect(nativeSol(0)).toBeNull();
    const blank = unpriced(ext[0]!, "No market data");
    expect(blank.priced).toBe(false);
    expect(blank.balanceTokens).toBe(3);
  });

  it("prices a realistic wallet and keeps an unknown mint as no market data", async () => {
    const fetchImpl: FetchLike = async (url, init) => {
      const href = String(url);
      if (href.includes("api.mainnet-beta.solana.com")) {
        const body = JSON.parse(String(init?.body ?? "{}"));
        return rpc(body);
      }
      if (href.includes("/coins/list")) {
        return {
          status: 200,
          body: [
            { id: "solana", platforms: { solana: "So11111111111111111111111111111111111111112" } },
            { id: "usd-coin", platforms: { solana: USDC } },
            { id: "jupiter-exchange-solana", platforms: { solana: JUP } },
            { id: "bonk", platforms: { solana: BONK } },
            { id: "dogwifcoin", platforms: { solana: WIF } },
          ],
        };
      }
      const mint = decodeURIComponent(href.split("/tokens/")[1]?.split("/")[0] ?? href.split("/token_price/")[1] ?? "");
      if (mint === UNKNOWN) return { status: 404, body: {} };
      if (href.includes("/pools") && mint === ILLIQUID) return pool(ILLIQUID, 0.0000004, 30, 2);
      if (href.includes("/info")) {
        return { status: 200, body: { data: { attributes: { symbol: mint === PYUSD ? "PYUSD" : "TOK", name: "Token", decimals: 6, mint_authority: null, freeze_authority: null, is_honeypot: "false" } } } };
      }
      if (href.includes("/pools")) return pool(mint || BONK, mint === BONK ? 0.000002 : 1, 5_000_000, 100_000);
      if (href.includes("ohlcv") || href.includes("top_holders") || href.includes("trades") || href.includes("liquidity") || href.includes("token_price")) return { status: 404, body: {} };
      return { status: 404, body: {} };

      function pool(mint: string, price: number, reserve: number, vol: number) {
        return {
          status: 200,
          body: {
            data: [
              {
                attributes: { address: `pool-${mint.slice(0, 4)}`, name: "POOL", base_token_price_usd: String(price), reserve_in_usd: String(reserve), volume_usd: { h1: String(vol), h24: String(vol) } },
                relationships: { base_token: { data: { id: `solana_${mint}` } }, dex: { data: { id: "raydium" } } },
              },
            ],
          },
        };
      }
      function rpc(body: { method?: string; params?: any[] }) {
        if (body.method === "getBalance") return { status: 200, body: { result: { value: 1_500_000_000 } } };
        const program = body.params?.[1]?.programId;
        const rows =
          program === "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"
            ? [account(PYUSD, "10", 6)]
            : [account(USDC, "20", 6), account(JUP, "5", 6), account(BONK, "1000000", 5), account(WIF, "3", 6), account(ILLIQUID, "1000000", 6), account(UNKNOWN, "7", 9)];
        return { status: 200, body: { result: { value: rows } } };
      }
    };

    const app = createApp({
      env: { ...readEnv({}), apiKey: "test", dailyBudget: 500, pollMs: 0, mainnetRpc: "https://api.mainnet-beta.solana.com", devnetRpc: "https://api.devnet.solana.com" },
      store: memoryStore(),
      fetch: async (url, init) => fetchImpl(url, init ?? {}),
      genesis: async () => ({ holds: false, mints: [] }),
      now: () => Date.parse("2026-12-07T12:00:00.000Z"),
    });
    const res = await app.handle(new Request(`http://pocket.test/v1/book?wallet=${WALLET}&mode=live&cluster=mainnet`));
    expect(res.status).toBe(200);
    const body = await res.json();
    const symbols = body.rows.map((r: { symbol: string }) => r.symbol);
    expect(symbols).toContain("SOL");
    expect(body.rows.find((r: { symbol: string }) => r.symbol === "SOL").quotedUsd).toBeGreaterThan(0);
    expect(body.unpriced.map((r: { mint: string }) => r.mint)).toContain(UNKNOWN);
    const unknown = body.unpriced.find((r: { mint: string }) => r.mint === UNKNOWN);
    expect(unknown.reason).toMatch(/No market data/);
    expect(unknown.balanceTokens).toBe(7);
    const illiquid = body.rows.find((r: { mint: string }) => r.mint === ILLIQUID);
    expect(illiquid.realisableUsd).toBeLessThan(illiquid.quotedUsd);
    const token2022 = body.rows.find((r: { mint: string }) => r.mint === PYUSD);
    expect(token2022.quotedUsd).toBeGreaterThan(0);
  });
});

describe("launch stage", () => {
  const snap = (dex: string, reserveUsd: number, name = "") => ({ address: dex, name, dex, priceUsd: 1, reserveUsd, volumeH1Usd: reserveUsd, volumeH24Usd: reserveUsd * 24 });

  it("reads a coin still on pump.fun's bonding curve", () => {
    const stage = launchStage([snap("pump-fun", 30_000)]);
    expect(stage?.stage).toBe("curve");
    expect(stage?.launchpad).toBe("pump.fun");
  });

  it("reads a pump.fun coin that graduated to PumpSwap", () => {
    expect(launchStage([snap("pumpswap", 80_000, "COIN / SOL")])).toMatchObject({ stage: "graduated", launchpad: "pump.fun", venue: "pumpswap" });
  });

  it("reads a StonkFun coin that graduated to Raydium", () => {
    expect(launchStage([snap("raydium", 90_000), snap("stonkfun", 100)])).toMatchObject({ stage: "graduated", launchpad: "StonkFun" });
  });

  it("ignores launchpad pools where the token is only the quote side", () => {
    // Bonk's pool list carries letsbonk curve pools for coins quoted in BONK.
    const quoted = { ...snap("letsbonk-fun", 5_000, "NEW / Bonk"), baseIsToken: false };
    expect(launchStage([snap("meteora", 190_000, "Bonk / USDC"), quoted])).toBeNull();
    expect(launchStage([{ ...snap("pumpswap", 900_000, "COIN / SOL"), baseIsToken: false }])).toBeNull();
  });

  it("says nothing for a coin with no launchpad pool", () => {
    expect(launchStage([snap("orca", 1_000_000)])).toBeNull();
    expect(launchStage([])).toBeNull();
  });
});

describe("largest recent trade", () => {
  const trade = (at: string, usd: string, anomalous = false) => ({ attributes: { block_timestamp: at, volume_in_usd: usd, is_anomalous: anomalous } });
  const since = Date.parse("2026-12-09T19:00:00Z") / 1000;

  it("takes the largest trade in the window and skips anomalous ones", () => {
    const body = {
      data: [
        trade("2026-12-09T18:30:00Z", "90000"),
        trade("2026-12-09T19:10:00Z", "1200.5"),
        trade("2026-12-09T19:40:00Z", "8000"),
        trade("2026-12-09T19:50:00Z", "50000", true),
      ],
    };
    expect(largestTradeUsd(body, since)).toBe(8000);
  });

  it("is null when no trade in the window has a USD value", () => {
    expect(largestTradeUsd({ data: [trade("2026-12-09T18:00:00Z", "500")] }, since)).toBeNull();
    expect(largestTradeUsd({}, since)).toBeNull();
  });
});
