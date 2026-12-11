import nacl from "tweetnacl";
import bs58 from "bs58";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import type { FetchLike } from "../src/coingecko";
import { readEnv } from "../src/env";
import { memoryStore } from "../src/store";
import type { Dripper } from "../src/drip";

const neverFetch: FetchLike = async () => {
  throw new Error("network should not be called");
};

function wallet() {
  const kp = nacl.sign.keyPair();
  return { kp, address: bs58.encode(kp.publicKey) };
}

function appFor(over: { key?: string; budget?: number; fetch?: FetchLike; genesis?: (w: string) => Promise<{ holds: boolean; mints: string[]; reason?: string }>; drip?: Dripper | null; dripCap?: number } = {}) {
  let clock = Date.parse("2026-12-07T12:00:00.000Z");
  const store = memoryStore();
  const pushed: Array<{ token: string; title: string; body: string }> = [];
  const app = createApp({
    env: {
      ...readEnv({}),
      apiKey: over.key ?? "",
      dailyBudget: over.budget ?? 250,
      pollMs: 0,
      jupiterQuoteUrl: "https://jupiter.test/quote",
      jupiterSwapUrl: "https://jupiter.test/swap",
      dripDailyCap: over.dripCap ?? 100,
    },
    store,
    fetch: over.fetch ?? neverFetch,
    now: () => clock,
    genesis: over.genesis ?? (async () => ({ holds: false, mints: [], reason: "devnet" })),
    push: async (token, title, body) => {
      pushed.push({ token, title, body });
    },
    drip: over.drip ?? null,
  });
  return {
    app,
    store,
    pushed,
    advance(ms: number) {
      clock += ms;
    },
  };
}

async function post(app: ReturnType<typeof createApp>, path: string, body: unknown) {
  return app.handle(new Request(`http://pocket.test${path}`, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }));
}

describe("proxy", () => {
  it("answers /health even when the CoinGecko key is missing", async () => {
    const { app } = appFor();
    const res = await app.handle(new Request("http://pocket.test/health"));
    expect(res.status).toBe(200);
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.coingecko).toBe("missing-key");
  });

  it("refuses a historical price without a CoinGecko key", async () => {
    const { app } = appFor();
    const res = await app.handle(new Request("http://pocket.test/v1/price-on?mint=DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263&date=07-12-2025"));
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.error).toMatch(/COINGECKO_API_KEY/);
  });

  it("serves a labelled sample book when no CoinGecko key is set", async () => {
    const { address } = wallet();
    const { app } = appFor();
    const res = await app.handle(new Request(`http://pocket.test/v1/book?wallet=${address}&mode=judge&cluster=devnet`));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.bookKind).toBe("fixture");
    expect(body.attribution).toBe("Data by Coingecko API");
    expect(body.label).toMatch(/NOT LIVE/);
    const thin = body.rows.find((r: { symbol: string }) => r.symbol === "THIN");
    expect(thin.realisableUsd).toBeLessThan(thin.quotedUsd / 2);
    expect(body.rows.some((r: { harderThanQuote: boolean }) => r.harderThanQuote)).toBe(true);
  });

  it("reports the sample pool drain on the watchlist so a liquidity alert can explain it", async () => {
    const { app } = appFor();
    const res = await app.handle(new Request("http://pocket.test/v1/watch?mints=ThinMint111111111111111111111111111111111"));
    expect(res.status).toBe(200);
    const body = await res.json();
    const thin = body.rows[0];
    expect(thin.symbol).toBe("THIN");
    expect(thin.lpRemovedPct).toBeGreaterThan(15);
    const token = await app.handle(new Request(`http://pocket.test/v1/tokens/${thin.mint}?wallet=wallet&mode=judge`));
    expect(token.status).toBe(200);
    const bodyToken = await token.json();
    expect(bodyToken.row.priceChange1hPct).toBe(-8);
    expect(bodyToken.row.priceChange24hPct).toBe(-22);
    expect(thin.source).toBe("fixture");
  });

  it("plans a plain-English rule, blocks a bad guard, and records a paper fill", async () => {
    const { address } = wallet();
    const { app, advance } = appFor();
    const planned = await post(app, "/v1/runs", {
      wallet: address,
      mint: "CalmMint111111111111111111111111111111111",
      rule: "sell all of CALM within 6 hours, never lose more than 2% to impact",
      mode: "judge",
      cluster: "devnet",
      holdings: [{ symbol: "CALM", mint: "CalmMint111111111111111111111111111111111" }],
    });
    expect(planned.status).toBe(201);
    const created = await planned.json();
    expect(created.run.label).toMatch(/JUDGE MODE/);
    expect(created.run.tranches.length).toBeGreaterThan(0);
    const id = created.run.id;
    const index = created.run.tranches[0].index;
    const checked = await post(app, `/v1/runs/${id}/tranches/${index}/check`, {});
    expect(checked.status).toBe(200);
    const checkBody = await checked.json();
    expect(checkBody.outcome.pass).toBe(true);
    expect(checkBody.sign.kind).toBe("devnet-memo");
    expect(checkBody.sign.memo).toMatch(/paper/);
    const recorded = await post(app, `/v1/runs/${id}/tranches/${index}/record`, { signature: "5".repeat(64) });
    expect(recorded.status).toBe(200);
    const saved = await recorded.json();
    expect(saved.run.tranches[0].paper).toBe(true);
    expect(saved.run.tranches[0].paperFillUsd).toBeGreaterThan(0);
    expect(saved.run.tranches[0].signature).toBeTruthy();

    advance(2 * 3_600_000);
    await app.tick();
    const alerts = await app.handle(new Request(`http://pocket.test/v1/alerts?wallet=${address}`));
    const inbox = await alerts.json();
    expect(inbox.alerts.length).toBeGreaterThan(0);
  });

  it("refuses a live swap on devnet", async () => {
    const { address } = wallet();
    const { app } = appFor();
    const res = await post(app, "/v1/runs", {
      wallet: address,
      mint: "CalmMint111111111111111111111111111111111",
      rule: "sell all within 2 hours",
      mode: "live",
      cluster: "devnet",
    });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/no devnet/);
  });

  it("asks when the rule has no deadline", async () => {
    const { address } = wallet();
    const { app } = appFor();
    const res = await post(app, "/v1/plan", { wallet: address, mint: "CalmMint111111111111111111111111111111111", rule: "sell half", mode: "judge", cluster: "devnet" });
    expect((await res.json()).kind).toBe("question");
  });

  it("stops at the shared budget unless a signed Genesis check passes", async () => {
    const w = wallet();
    const { app } = appFor({ key: "test-key", budget: 0, genesis: async () => ({ holds: true, mints: ["SgtMint11111111111111111111111111111111111"] }) });
    const blocked = await app.handle(new Request(`http://pocket.test/v1/book?wallet=${w.address}&mode=judge&cluster=devnet`));
    expect(blocked.status).toBe(429);

    const challenge = await post(app, "/v1/genesis/challenge", { wallet: w.address });
    const ch = await challenge.json();
    const sig = nacl.sign.detached(new TextEncoder().encode(ch.message), w.kp.secretKey);
    const verified = await post(app, "/v1/genesis/verify", { nonce: ch.nonce, signatureBase64: Buffer.from(sig).toString("base64") });
    expect(verified.status).toBe(200);
    expect((await verified.json()).perk).toBe(true);

    let calls = 0;
    const fetching: FetchLike = async (url) => {
      calls += 1;
      if (String(url).includes("/pools")) {
        return { status: 200, body: { data: [{ attributes: { address: "pool", name: "BONK/SOL", base_token_price_usd: "0.00002", reserve_in_usd: "5000000", volume_usd: { h1: "100000", h24: "2000000" } }, relationships: { base_token: { data: { id: "solana_DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263" } }, dex: { data: { id: "raydium" } } } }] } };
      }
      if (String(url).includes("/info")) return { status: 200, body: { data: { attributes: { symbol: "BONK", name: "Bonk", decimals: 5, mint_authority: null, freeze_authority: null, is_honeypot: "false" } } } };
      if (String(url).includes("ohlcv")) return { status: 200, body: { data: { attributes: { ohlcv_list: [[1_700_000_000, 0.00002, 0.00002, 0.00002, 0.00002, 100000]] } } } };
      if (String(url).includes("top_holders")) return { status: 200, body: { data: { attributes: { holders: [] } } } };
      return { status: 404, body: {} };
    };
    const perk = appFor({ key: "test-key", budget: 0, fetch: fetching, genesis: async () => ({ holds: true, mints: ["Sgt"] }) });
    const ch2 = await post(perk.app, "/v1/genesis/challenge", { wallet: w.address });
    const body2 = await ch2.json();
    const sig2 = nacl.sign.detached(new TextEncoder().encode(body2.message), w.kp.secretKey);
    await post(perk.app, "/v1/genesis/verify", { nonce: body2.nonce, signatureBase64: Buffer.from(sig2).toString("base64") });
    const open = await perk.app.handle(new Request(`http://pocket.test/v1/book?wallet=${w.address}&mode=judge&cluster=devnet`));
    expect(open.status).toBe(200);
    expect(calls).toBeGreaterThan(0);
    const book = await open.json();
    expect(book.bookKind).toBe("paper");
    expect(book.budget.perk).toBe(true);
  });

  it("says where each figure came from, with the pool and the time CoinGecko answered, and never the key", async () => {
    const { address } = wallet();
    const bonk = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
    const pool = "Ad4tRzxj6GqWSHk3o4Yx4KmCGXTcFjUBXLYJ3oyjsPDN";
    const fetching: FetchLike = async (url) => {
      const u = String(url);
      if (u.includes("/tokens/" + bonk + "/pools")) {
        return { status: 200, body: { data: [{ attributes: { address: pool, name: "BONK/SOL", base_token_price_usd: "0.00002", reserve_in_usd: "5000000", volume_usd: { h1: "100000", h24: "2000000" } }, relationships: { base_token: { data: { id: `solana_${bonk}` } }, dex: { data: { id: "raydium" } } } }] } };
      }
      if (u.includes("/info")) return { status: 200, body: { data: { attributes: { symbol: "BONK", name: "Bonk", decimals: 5, mint_authority: "no", freeze_authority: "no", is_honeypot: "no" } } } };
      if (u.includes("ohlcv")) return { status: 200, body: { data: { attributes: { ohlcv_list: [[1_700_000_000, 0.00002, 0.00002, 0.00002, 0.00002, 100000]] } } } };
      return { status: 404, body: {} };
    };
    const { app } = appFor({ key: "test-key", fetch: fetching });
    const res = await app.handle(new Request(`http://pocket.test/v1/tokens/${bonk}?wallet=${address}&mode=judge`));
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toContain("test-key");
    const sources = JSON.parse(text).row.sources;
    expect(sources.price).toMatchObject({ provider: "CoinGecko", endpoint: `GET /onchain/networks/solana/tokens/${bonk}/pools`, pool });
    expect(Date.parse(sources.price.fetchedAt)).not.toBeNaN();
    expect(sources.candles.endpoint).toBe(`GET /onchain/networks/solana/pools/${pool}/ohlcv/hour`);
    expect(sources.security).toMatchObject({ endpoint: `GET /onchain/networks/solana/tokens/${bonk}/info`, pool: null });
    // CoinGecko had no holders or liquidity events here, so those figures claim no source.
    expect(sources.holders).toBeUndefined();
    expect(sources.lp).toBeUndefined();
  });

  it("prices a paper portfolio token at its paper size on every screen in judge mode", async () => {
    const { address } = wallet();
    const bonk = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
    const fetching: FetchLike = async (url) => {
      if (String(url).includes("/pools")) {
        return { status: 200, body: { data: [{ attributes: { address: "pool", name: "BONK/SOL", base_token_price_usd: "0.00002", reserve_in_usd: "5000000", volume_usd: { h1: "100000", h24: "2000000" } }, relationships: { base_token: { data: { id: `solana_${bonk}` } }, dex: { data: { id: "raydium" } } } }] } };
      }
      if (String(url).includes("/info")) return { status: 200, body: { data: { attributes: { symbol: "BONK", name: "Bonk", decimals: 5, mint_authority: null, freeze_authority: null, is_honeypot: "false" } } } };
      return { status: 404, body: {} };
    };
    const { app } = appFor({ key: "test-key", fetch: fetching });
    // The phone asks for $2,000. Portfolio and Exit rank hold $2,500 of BONK.
    const token = await app.handle(new Request(`http://pocket.test/v1/tokens/${bonk}?wallet=${address}&mode=judge&positionUsd=2000`));
    expect(token.status).toBe(200);
    expect((await token.json()).row.quotedUsd).toBeCloseTo(2500);
  });

  it("rejects a path-like mint and reports no market data without inventing a price", async () => {
    const { address } = wallet();
    const { app } = appFor({ key: "test-key" });
    const bad = await app.handle(new Request(`http://pocket.test/v1/tokens/notamint?wallet=${address}&mode=judge`));
    expect(bad.status).toBe(400);

    const mint = "So11111111111111111111111111111111111111112";
    const calls: string[] = [];
    const fetching: FetchLike = async (url) => {
      calls.push(String(url));
      if (String(url).includes("token_price")) {
        return { status: 200, body: { data: { attributes: { token_prices: { [mint]: "142.5" } } } } };
      }
      if (String(url).includes("/ohlcv") || String(url).includes("/trades") || String(url).includes("liquidity_events")) {
        throw new Error("pool routes must not run when the price has no pool address");
      }
      return { status: 404, body: {} };
    };
    const priced = appFor({ key: "test-key", fetch: fetching });
    const token = await priced.app.handle(new Request(`http://pocket.test/v1/tokens/${mint}?wallet=${address}&mode=judge`));
    expect(token.status).toBe(200);
    const body = await token.json();
    expect(body.priced).toBeUndefined();
    expect(body.row.priceUsd).toBeCloseTo(142.5);
    expect(body.row.realisableUsd).toBeNull();
    expect(calls.some((url) => url.includes("/ohlcv"))).toBe(false);

    const empty: FetchLike = async () => ({ status: 404, body: {} });
    const missing = appFor({ key: "test-key", fetch: empty });
    const none = await missing.app.handle(new Request(`http://pocket.test/v1/tokens/${mint}?wallet=${address}&mode=judge`));
    expect(none.status).toBe(200);
    const blank = await none.json();
    expect(blank.priced).toBe(false);
    expect(blank.reason).toMatch(/Nothing here is a price/);
    expect(blank.row).toBeUndefined();

    const limited: FetchLike = async () => ({ status: 429, body: {} });
    const slow = appFor({ key: "test-key", fetch: limited });
    const rate = await slow.app.handle(new Request(`http://pocket.test/v1/tokens/${mint}?wallet=${address}&mode=judge`));
    expect(rate.status).toBe(429);
    expect((await rate.json()).error).toMatch(/rate limit/);
  });

  it("rejects a genesis signature from the wrong key", async () => {
    const w = wallet();
    const other = wallet();
    const { app } = appFor();
    const challenge = await post(app, "/v1/genesis/challenge", { wallet: w.address });
    const ch = await challenge.json();
    const sig = nacl.sign.detached(new TextEncoder().encode(ch.message), other.kp.secretKey);
    const verified = await post(app, "/v1/genesis/verify", { nonce: ch.nonce, signatureBase64: Buffer.from(sig).toString("base64") });
    expect(verified.status).toBe(401);
  });
});

function fakeDrip(balances: Record<string, bigint> = {}) {
  const faucet = wallet().address;
  const sent: Array<{ owner: string; lamports: bigint }> = [];
  const drip: Dripper = {
    faucet,
    async balance(owner) {
      return balances[owner] ?? (owner === faucet ? 5_000_000_000n : 0n);
    },
    async send(owner, lamports) {
      sent.push({ owner, lamports });
      return `sig-${sent.length}`;
    },
  };
  return { drip, sent, faucet };
}

describe("devnet drip", () => {
  it("answers 503 with the faucet link when no secret is set", async () => {
    const { app } = appFor();
    const res = await post(app, "/v1/devnet/drip", { wallet: wallet().address });
    expect(res.status).toBe(503);
    expect((await res.json()).error).toContain("faucet.solana.com");
  });

  it("rejects a body without a wallet address", async () => {
    const { app } = appFor({ drip: fakeDrip().drip });
    const res = await post(app, "/v1/devnet/drip", { wallet: "not-a-wallet" });
    expect(res.status).toBe(400);
  });

  it("sends 0.01 SOL once per wallet per 24 hours", async () => {
    const f = fakeDrip();
    const { app, advance } = appFor({ drip: f.drip });
    const judge = wallet().address;
    const first = await post(app, "/v1/devnet/drip", { wallet: judge });
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({ sent: true, lamports: "10000000", signature: "sig-1" });
    expect(f.sent).toEqual([{ owner: judge, lamports: 10_000_000n }]);

    const again = await post(app, "/v1/devnet/drip", { wallet: judge });
    expect(again.status).toBe(429);

    advance(24 * 3_600_000 + 1);
    const nextDay = await post(app, "/v1/devnet/drip", { wallet: judge });
    expect(nextDay.status).toBe(200);
    expect(f.sent).toHaveLength(2);
  });

  it("sends nothing to a wallet that can already pay the fee", async () => {
    const judge = wallet().address;
    const f = fakeDrip({ [judge]: 2_000_000n });
    const { app } = appFor({ drip: f.drip });
    const res = await post(app, "/v1/devnet/drip", { wallet: judge });
    expect(res.status).toBe(200);
    expect((await res.json()).sent).toBe(false);
    expect(f.sent).toHaveLength(0);
  });

  it("stops at the daily cap for the whole server", async () => {
    const f = fakeDrip();
    const { app } = appFor({ drip: f.drip, dripCap: 2 });
    expect((await post(app, "/v1/devnet/drip", { wallet: wallet().address })).status).toBe(200);
    expect((await post(app, "/v1/devnet/drip", { wallet: wallet().address })).status).toBe(200);
    expect((await post(app, "/v1/devnet/drip", { wallet: wallet().address })).status).toBe(429);
  });

  it("lets only one of several parallel requests from a wallet through", async () => {
    const f = fakeDrip();
    const { app } = appFor({ drip: f.drip });
    const judge = wallet().address;
    const results = await Promise.all([1, 2, 3, 4, 5].map(() => post(app, "/v1/devnet/drip", { wallet: judge })));
    expect(results.map((r) => r.status).sort()).toEqual([200, 429, 429, 429, 429]);
    expect(f.sent).toHaveLength(1);
  });

  it("holds the daily cap when many wallets ask at once", async () => {
    const f = fakeDrip();
    const { app } = appFor({ drip: f.drip, dripCap: 2 });
    const results = await Promise.all([1, 2, 3, 4, 5].map(() => post(app, "/v1/devnet/drip", { wallet: wallet().address })));
    expect(results.filter((r) => r.status === 200)).toHaveLength(2);
    expect(f.sent).toHaveLength(2);
  });

  it("answers an already funded wallet once a day, then 429", async () => {
    const judge = wallet().address;
    const f = fakeDrip({ [judge]: 2_000_000n });
    let checks = 0;
    const counted: Dripper = { ...f.drip, balance: async (o) => { checks += 1; return f.drip.balance(o); } };
    const { app } = appFor({ drip: counted });
    expect((await post(app, "/v1/devnet/drip", { wallet: judge })).status).toBe(200);
    expect((await post(app, "/v1/devnet/drip", { wallet: judge })).status).toBe(429);
    expect(checks).toBe(1);
  });

  it("lets a wallet try again after an RPC failure", async () => {
    const f = fakeDrip();
    let fail = true;
    const flaky: Dripper = { ...f.drip, send: async (o, l) => { if (fail) throw new Error("rpc down"); return f.drip.send(o, l); } };
    const { app } = appFor({ drip: flaky });
    const judge = wallet().address;
    expect((await post(app, "/v1/devnet/drip", { wallet: judge })).status).toBeGreaterThanOrEqual(500);
    fail = false;
    expect((await post(app, "/v1/devnet/drip", { wallet: judge })).status).toBe(200);
  });

  it("names the faucet wallet when it runs dry", async () => {
    const f = fakeDrip();
    const empty: Dripper = { ...f.drip, balance: async (owner) => (owner === f.faucet ? 0n : 0n) };
    const { app } = appFor({ drip: empty });
    const res = await post(app, "/v1/devnet/drip", { wallet: wallet().address });
    expect(res.status).toBe(503);
    expect((await res.json()).error).toContain(f.faucet);
  });
});
