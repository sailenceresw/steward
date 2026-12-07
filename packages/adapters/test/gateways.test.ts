import { afterEach, describe, expect, it, vi } from "vitest";
import { TtlCache } from "../src/cache";
import { CoingeckoGateway } from "../src/coingecko";
import { USDC_MINT } from "../src/env";
import { HttpError, redactUrl } from "../src/http";
import { JupiterClient } from "../src/jupiter";

type Call = { url: string; init?: RequestInit };

/** Replaces fetch with a list of canned replies, served in order, and records each request. */
function stubFetch(replies: Array<{ status?: number; body: unknown }>) {
  const calls: Call[] = [];
  const queue = [...replies];
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const r = queue.shift();
    if (!r) throw new Error(`unexpected request to ${url}`);
    return new Response(typeof r.body === "string" ? r.body : JSON.stringify(r.body), { status: r.status ?? 200 });
  });
  return calls;
}

afterEach(() => vi.unstubAllGlobals());

const MINT = "So1aNaTokenMint1111111111111111111111111111";

describe("Coingecko gateway", () => {
  it("sends the key as a header, never in the URL, and serves repeats from the cache", async () => {
    const calls = stubFetch([{ body: { data: { attributes: { balances: [] } } } }]);
    const cg = new CoingeckoGateway("CG-secret", "https://cg.test/api/v3");
    await cg.walletBalances("Wallet111");
    await cg.walletBalances("Wallet111");
    expect(calls).toHaveLength(1);
    expect(cg.calls).toBe(1);
    expect(calls[0].url).not.toContain("CG-secret");
    expect((calls[0].init?.headers as Record<string, string>)["x-cg-pro-api-key"]).toBe("CG-secret");
    expect(calls[0].url).toContain("/onchain/wallets/Wallet111/balances?networks=solana");
  });

  it("reads balances, falls back to the raw amount, and tags every figure with its source", async () => {
    stubFetch([
      {
        body: {
          data: {
            attributes: {
              balances: [
                { address: MINT, symbol: "BONK", name: "Bonk", decimals: 5, balance: null, balance_raw: "250000000", price_usd: "0.00002", value_usd: "50", token_type: "token" },
                { address: "Other", symbol: "X", decimals: 6, balance: "10", price_usd: null, value_usd: null },
              ],
            },
          },
        },
      },
    ]);
    const [bonk, x] = await new CoingeckoGateway("k", "https://cg.test").walletBalances("W");
    expect(bonk.balance.value).toBe(2500);
    expect(bonk.valueUsd?.value).toBe(50);
    expect(bonk.balance.source.provider).toBe("coingecko");
    expect(bonk.balance.source.endpoint).toBe("/onchain/wallets/W/balances");
    expect(x.priceUsd).toBeNull();
    expect(x.valueUsd).toBeNull();
  });

  it("skips anomalous wallet trades and says when pages were left unread", async () => {
    const trade = (tx: string, ts: string, anomalous = false) => ({
      attributes: {
        tx_hash: tx,
        block_timestamp: ts,
        is_anomalous: anomalous,
        pool_address: "Pool",
        from_token_address: MINT,
        to_token_address: USDC_MINT,
        from_token_amount: "100",
        to_token_amount: "5",
        price_from_in_usd: "0.05",
        price_to_in_usd: "1",
        volume_in_usd: "5",
      },
    });
    const calls = stubFetch([
      { body: { data: [trade("a", "2026-12-01T10:00:00Z"), trade("bad", "2026-12-01T11:00:00Z", true)], meta: { next_cursor: "c2" } } },
      { body: { data: [trade("b", "2026-12-02T10:00:00Z")], meta: { next_cursor: "c3" } } },
    ]);
    const r = await new CoingeckoGateway("k", "https://cg.test").walletTrades("W", Date.parse("2026-11-20"), Date.parse("2026-12-03"), 2);
    expect(r.value.map((t) => t.txHash)).toEqual(["b", "a"]);
    expect(r.more).toBe(true);
    expect(calls[1].url).toContain("cursor=c2");
  });

  it("does not retry a 404 and reports it without the key", async () => {
    stubFetch([{ status: 404, body: "not found" }]);
    const err = await new CoingeckoGateway("k", "https://cg.test").walletBalances("W").catch((e) => e);
    expect(err).toBeInstanceOf(HttpError);
    expect((err as HttpError).status).toBe(404);
  });
});

describe("Jupiter client", () => {
  it("prices a sell into USDC from the order quote and converts impact to percent", async () => {
    const calls = stubFetch([{ body: { inAmount: "1000000000", outAmount: "41500000", priceImpactPct: "0.0123", router: "metis", requestId: "r", transaction: null } }]);
    const q = await new JupiterClient(null).quoteSell(MINT, 1000, 6);
    expect(q?.value.outUsd).toBeCloseTo(41.5);
    expect(q?.value.inTokens).toBe(1000);
    expect(q?.value.jupiterImpactPct).toBeCloseTo(1.23);
    expect(q?.source.provider).toBe("jupiter");
    expect(calls[0].url).toContain(`outputMint=${USDC_MINT}`);
    expect((calls[0].init?.headers as Record<string, string>)["x-api-key"]).toBeUndefined();
  });

  it("returns null when Jupiter has no route, and never asks for a zero-size quote", async () => {
    const calls = stubFetch([{ status: 400, body: { error: "no route" } }]);
    expect(await new JupiterClient("key").quoteSell(MINT, 5, 6)).toBeNull();
    expect(await new JupiterClient("key").quoteSell(MINT, 0, 6)).toBeNull();
    expect(calls).toHaveLength(1);
    expect((calls[0].init?.headers as Record<string, string>)["x-api-key"]).toBe("key");
  });

  it("never caches an order built for a wallet, because its transaction is single use", async () => {
    const reply = { body: { inAmount: "1", outAmount: "1", requestId: "r", transaction: "tx" } };
    const calls = stubFetch([reply, reply]);
    const j = new JupiterClient(null);
    const p = { inputMint: MINT, outputMint: USDC_MINT, amount: "1", taker: "Wallet" };
    await j.order(p);
    await j.order(p);
    expect(calls).toHaveLength(2);
  });
});

describe("TTL cache", () => {
  it("runs one load for concurrent callers of the same key", async () => {
    const cache = new TtlCache();
    let loads = 0;
    const load = async () => {
      loads++;
      await new Promise((r) => setTimeout(r, 10));
      return 7;
    };
    const [a, b] = await Promise.all([cache.getOrLoad("k", 1000, load), cache.getOrLoad("k", 1000, load)]);
    expect(a.value + b.value).toBe(14);
    expect(loads).toBe(1);
  });

  it("reloads when a caller needs fresher data than the stored entry's own TTL", async () => {
    const cache = new TtlCache();
    let loads = 0;
    const load = async () => ++loads;
    await cache.getOrLoad("k", 15 * 60_000, load);
    await new Promise((r) => setTimeout(r, 15));
    expect((await cache.getOrLoad("k", 15 * 60_000, load)).value).toBe(1);
    expect((await cache.getOrLoad("k", 5, load)).value).toBe(2);
  });
});

describe("LP pull inputs", () => {
  const at = new Date().toISOString();
  const src = { provider: "coingecko" as const, endpoint: "/t", params: {}, fetchedAt: at };
  const pool = (address: string) => ({ address, reserveUsd: { id: "r", value: 100_000, source: src }, tokenPriceUsd: { id: "p", value: 1, source: src } }) as never;
  const event = (ts: number, kind: string, usd: number) => ({ attributes: { block_timestamp: new Date(ts * 1000).toISOString(), kind, volume_in_usd: String(usd) } });

  it("pages liquidity events back a full hour, so an older remove in a busy hour still counts", async () => {
    const now = Math.floor(Date.now() / 1000);
    const calls = stubFetch([
      { body: { data: Array.from({ length: 50 }, (_, i) => event(now - 60 - i, "add", 1)), meta: { next_cursor: "c2" } } },
      { body: { data: [event(now - 1800, "remove", 40_000), event(now - 4000, "remove", 99_999)], meta: { next_cursor: "c3" } } },
    ]);
    const r = await new CoingeckoGateway("k", "https://cg.test").liquidityHour(pool("P"), Date.now(), null);
    expect(calls).toHaveLength(2);
    expect(r.hour).toMatchObject({ kind: "events", removedUsd: 40_000, removeEvents: 1 });
  });

  it("treats a saved snapshot from a different pool as unavailable", async () => {
    stubFetch([{ status: 404, body: {} }]);
    const r = await new CoingeckoGateway("k", "https://cg.test").liquidityHour(pool("NEW"), Date.now(), { at, reserveUsd: 500_000, priceUsd: 1, pool: "OLD" });
    expect(r.hour).toMatchObject({ kind: "unavailable", reason: expect.stringMatching(/different pool/) });
  });
});

describe("redactUrl", () => {
  it("hides keys in query strings and the Telegram bot token in paths", () => {
    expect(redactUrl("https://x.test/a?x_cg_pro_api_key=CG-1&b=2")).toBe("https://x.test/a?x_cg_pro_api_key=***&b=2");
    expect(redactUrl("https://api.telegram.org/bot123:ABC/sendMessage")).toBe("https://api.telegram.org/bot***/sendMessage");
  });
});
