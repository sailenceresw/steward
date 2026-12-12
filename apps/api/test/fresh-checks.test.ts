import bs58 from "bs58";
import nacl from "tweetnacl";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import type { FetchLike } from "../src/coingecko";
import { readEnv } from "../src/env";
import { memoryStore } from "../src/store";

const MINT = "FreshMint111111111111111111111111111111111";
const START = "2026-12-10T12:00:00.000Z";
const HOUR = 3_600_000;

/** One made-up token whose market can change after the plan is made. */
function setup() {
  let clock = Date.parse(START);
  const market = { price: 0.5, reserve: 400_000, h1: 60_000, down: false };
  let poolReads = 0;
  const fetch: FetchLike = async (url) => {
    const u = String(url);
    if (market.down) return { status: 503, body: {} };
    if (u.includes(`/tokens/${MINT}/pools`)) {
      poolReads += 1;
      return {
        status: 200,
        body: { data: [{ attributes: { address: "FreshPoo1111111111111111111111111111111111", name: "FRESH / SOL", base_token_price_usd: String(market.price), reserve_in_usd: String(market.reserve), volume_usd: { h1: String(market.h1), h24: "1440000" } }, relationships: { base_token: { data: { id: `solana_${MINT}` } }, dex: { data: { id: "raydium" } } } }] },
      };
    }
    if (u.includes(`/tokens/${MINT}/info`)) return { status: 200, body: { data: { attributes: { symbol: "FRESH", name: "Fresh", decimals: 6, mint_authority: null, freeze_authority: null, is_honeypot: "false" } } } };
    if (u.includes("/ohlcv/")) {
      const hour = Math.floor(Date.parse(START) / HOUR) * 3600;
      return { status: 200, body: { data: { attributes: { ohlcv_list: Array.from({ length: 48 }, (_, i) => [hour - i * 3600, 0.5, 0.5, 0.5, 0.5, 60_000]) } } } };
    }
    if (u.includes("top_holders")) return { status: 200, body: { data: { attributes: { holders: [] } } } };
    return { status: 404, body: {} };
  };
  const store = memoryStore();
  const app = createApp({ env: { ...readEnv({}), apiKey: "test-key", pollMs: 0, dailyBudget: 3000 }, store, fetch, now: () => clock });
  const wallet = bs58.encode(nacl.sign.keyPair().publicKey);
  const call = async (path: string, body: unknown) => {
    const res = await app.handle(new Request(`http://pocket.test${path}`, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }));
    return { status: res.status, body: await res.json() };
  };
  const arm = async (rule: string) => (await call("/v1/runs", { wallet, mint: MINT, rule, mode: "judge", cluster: "devnet", holdings: [{ symbol: "FRESH", mint: MINT }] })).body.run;
  const run = (id: string) => store.read().runs.find((r) => r.id === id)!;
  const alerts = (kind: string) => store.read().alerts.filter((a) => a.kind === kind).length;
  return { app, store, market, call, arm, run, alerts, reads: () => poolReads, advance: (ms: number) => (clock += ms) };
}

describe("checks read the market again", () => {
  it("stops a sale when the price fell under the floor after the plan was made", async () => {
    const s = setup();
    const { id } = await s.arm("sell all within 6 hours, floor at $0.40");
    expect((await s.call(`/v1/runs/${id}/tranches/0/check`, {})).body.outcome.pass).toBe(true);
    s.market.price = 0.3;
    s.advance(10 * 60_000);
    const { outcome, sign } = (await s.call(`/v1/runs/${id}/tranches/0/check`, {})).body;
    expect(outcome).toMatchObject({ pass: false, guard: "minPrice" });
    expect(sign).toBeNull();
  });

  it("uses the volume of the last hour, not the hour of the plan", async () => {
    const s = setup();
    const { id } = await s.arm("sell all within 6 hours");
    s.market.h1 = 1_000;
    s.advance(10 * 60_000);
    expect((await s.call(`/v1/runs/${id}/tranches/0/check`, {})).body.outcome).toMatchObject({ pass: false, guard: "participationCap" });
    s.market.h1 = 60_000;
    s.advance(10 * 60_000);
    expect((await s.call(`/v1/runs/${id}/tranches/0/check`, {})).body.outcome.pass).toBe(true);
  });

  it("keeps a sale waiting through a quiet hour and drops the reason when it would pass", async () => {
    const s = setup();
    const { id } = await s.arm("sell all within 6 hours");
    const path = `/v1/runs/${id}/tranches/0/check`;
    s.market.h1 = 1_000;
    s.advance(10 * 60_000);
    expect((await s.call(path, {})).body.outcome).toMatchObject({ pass: false, guard: "participationCap" });
    // Held, not over: it can be signed later, and the timer keeps checking it.
    expect(s.run(id).tranches[0]).toMatchObject({ status: "pending", blockReason: expect.stringContaining("last hour volume $1,000") });
    s.market.h1 = 2_000;
    s.advance(21 * 60_000);
    await s.app.tick();
    expect(s.run(id).tranches[0]!.blockReason).toContain("last hour volume $2,000");
    expect(s.alerts("blocked")).toBe(1);
    s.market.h1 = 60_000;
    s.advance(21 * 60_000);
    await s.app.tick();
    expect(s.run(id).tranches[0]!.status).toBe("pending");
    expect(s.run(id).tranches[0]!.blockReason).toBeUndefined();
    expect(s.alerts("due")).toBe(1);
  });

  it("announces one quiet spell once, though its figures change", async () => {
    const s = setup();
    await s.arm("sell all within 6 hours");
    for (const h1 of [1_000, 1_500, 2_000]) {
      s.market.h1 = h1;
      s.advance(21 * 60_000);
      await s.app.tick();
    }
    expect(s.alerts("blocked")).toBe(1);
    expect(s.store.read().alerts[0]!.title).toContain("waits for a busier hour");
  });

  it("records a paper fill at the price of the check and leaves the plan's figures alone", async () => {
    const s = setup();
    const planned = await s.arm("sell all within 6 hours");
    s.market.price = 0.45;
    s.advance(10 * 60_000);
    expect((await s.call(`/v1/runs/${planned.id}/tranches/0/check`, {})).body.outcome.pass).toBe(true);
    const signature = bs58.encode(nacl.randomBytes(64));
    const saved = (await s.call(`/v1/runs/${planned.id}/tranches/0/record`, { signature })).body.run;
    expect(saved.tranches[0].status).toBe("signed");
    // Down 10% with the price. A cheaper bag also moves the same pool a little less.
    expect(saved.tranches[0].paperFillUsd / planned.tranches[0].expectedOutUsd).toBeCloseTo(0.9, 2);
    expect(saved.tranches[0].expectedOutUsd).toBe(planned.tranches[0].expectedOutUsd);
    expect(saved.row.priceUsd).toBe(0.5);
  });

  it("refuses a mainnet sale when the market cannot be read, and lets a paper one use the last read", async () => {
    const s = setup();
    const { id } = await s.arm("sell all within 6 hours");
    s.market.down = true;
    s.advance(10 * 60_000);
    expect((await s.call(`/v1/runs/${id}/tranches/0/check`, {})).status).toBe(200);
    s.store.update((db) => {
      db.runs.find((r) => r.id === id)!.mode = "live";
    });
    s.advance(10 * 60_000);
    const refused = await s.call(`/v1/runs/${id}/tranches/0/check`, {});
    expect(refused.status).toBe(503);
    expect(refused.body.error).toMatch(/was not checked or sent/);
    expect(s.run(id).tranches[0]!.status).toBe("pending");
  });

  it("does not read the market for every tick once a due sale was announced", async () => {
    const s = setup();
    await s.arm("sell all within 6 hours");
    s.advance(6 * 60_000);
    await s.app.tick();
    const after = s.reads();
    for (let i = 0; i < 20; i++) {
      s.advance(2 * 60_000);
      await s.app.tick();
    }
    expect(s.reads()).toBe(after);
    s.advance(30 * 60_000);
    await s.app.tick();
    expect(s.reads()).toBe(after + 1);
  });
});
