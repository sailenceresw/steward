import bs58 from "bs58";
import nacl from "tweetnacl";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import type { FetchLike } from "../src/coingecko";
import { readEnv } from "../src/env";
import { slotForRest } from "../src/fit";
import { memoryStore, type RunRecord } from "../src/store";

const MINT = "QuietMint111111111111111111111111111111111";
const START = "2026-12-10T12:00:00.000Z";
const HOUR = 3_600_000;
const MIN = 60_000;

/** A token that usually trades $60,000 an hour, so a sale is planned at up to $6,000, then goes quiet. */
function setup() {
  let clock = Date.parse(START);
  /** Raw token amounts Jupiter was asked to build a swap for. */
  const swaps: number[] = [];
  const market = { price: 0.5, reserve: 400_000, h1: 60_000 };
  const fetch: FetchLike = async (url) => {
    const u = String(url);
    if (u.startsWith("https://jupiter.test/")) {
      const q = new URL(u).searchParams;
      const amount = Number(q.get("amount"));
      const outAmount = String(Math.round(amount * market.price * 0.999));
      if (q.get("taker")) swaps.push(amount);
      return { status: 200, body: { inAmount: String(amount), outAmount, ...(q.get("taker") ? { transaction: "A".repeat(40), requestId: "r" } : {}) } };
    }
    if (u.includes(`/tokens/${MINT}/pools`)) {
      return { status: 200, body: { data: [{ attributes: { address: "QuietPoo1111111111111111111111111111111111", name: "QUIET / SOL", base_token_price_usd: String(market.price), reserve_in_usd: String(market.reserve), volume_usd: { h1: String(market.h1), h24: "1440000" } }, relationships: { base_token: { data: { id: `solana_${MINT}` } }, dex: { data: { id: "raydium" } } } }] } };
    }
    if (u.includes(`/tokens/${MINT}/info`)) return { status: 200, body: { data: { attributes: { symbol: "QUIET", name: "Quiet", decimals: 6, mint_authority: null, freeze_authority: null, is_honeypot: "false" } } } };
    if (u.includes("/ohlcv/")) {
      const hour = Math.floor(Date.parse(START) / HOUR) * 3600;
      return { status: 200, body: { data: { attributes: { ohlcv_list: Array.from({ length: 48 }, (_, i) => [hour - i * 3600, 0.5, 0.5, 0.5, 0.5, 60_000]) } } } };
    }
    if (u.includes("top_holders")) return { status: 200, body: { data: { attributes: { holders: [] } } } };
    return { status: 404, body: {} };
  };
  const store = memoryStore();
  const app = createApp({ env: { ...readEnv({}), jupiterQuoteUrl: "https://jupiter.test/order", apiKey: "test-key", pollMs: 0, dailyBudget: 3000 }, store, fetch, now: () => clock });
  const wallet = bs58.encode(nacl.sign.keyPair().publicKey);
  const call = async (path: string, body?: unknown) => {
    const res = await app.handle(new Request(`http://pocket.test${path}`, body === undefined ? {} : { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }));
    return { status: res.status, body: await res.json() };
  };
  const arm = async (rule: string, mode: "judge" | "live" = "judge") => (await call("/v1/runs", { wallet, mint: MINT, rule, mode, cluster: mode === "live" ? "mainnet" : "devnet", holdings: [{ symbol: "QUIET", mint: MINT }], positionUsd: 2_500 })).body.run;
  const run = (id: string) => store.read().runs.find((r) => r.id === id)!;
  const total = (id: string) => run(id).tranches.reduce((a, t) => a + t.sizeTokens, 0) + (run(id).shortfallTokens ?? 0);
  return { market, swaps, call, arm, run, total, advance: (ms: number) => (clock += ms), now: () => clock };
}

const signature = () => bs58.encode(nacl.randomBytes(64));

describe("signing the part that fits", () => {
  it("offers a smaller sale in a quiet hour, records exactly that, and plans the rest an hour later", async () => {
    const s = setup();
    const armed = await s.arm("sell all within 12 hours");
    const planned = armed.tranches[0].sizeTokens as number;
    const before = s.total(armed.id);
    s.market.h1 = 3_000;
    s.advance(10 * MIN);
    const path = `/v1/runs/${armed.id}/tranches/0`;
    const refused = (await s.call(`${path}/check`, {})).body;
    expect(refused).toMatchObject({ sign: null, outcome: { pass: false, guard: "participationCap" } });
    // 10% of $3,000, a little under.
    expect(refused.fit.usd).toBeCloseTo(291, 0);
    expect(refused.fit.sizeTokens).toBeLessThan(planned);
    expect(refused.fit.plannedTokens).toBe(planned);
    // The offer alone changes nothing.
    expect(s.run(armed.id).tranches[0]!.sizeTokens).toBe(planned);

    const ok = (await s.call(`${path}/check`, { sizeTokens: refused.fit.sizeTokens })).body;
    expect(ok.outcome.pass).toBe(true);
    expect(ok.outcome.trail).toHaveLength(8);
    expect(ok.sign.memo).toContain(refused.fit.sizeTokens.toFixed(4));
    // Still nothing until the wallet signed.
    expect(s.run(armed.id).tranches[0]!.sizeTokens).toBe(planned);

    const saved = (await s.call(`${path}/record`, { signature: signature() })).body;
    expect(saved.recorded).toBe(true);
    expect(saved.run.tranches[0]).toMatchObject({ status: "signed", sizeTokens: refused.fit.sizeTokens });
    expect(saved.run.tranches[0].paperFillUsd).toBeLessThan(300);
    const rest = saved.run.tranches.at(-1);
    expect(rest).toMatchObject({ status: "pending", index: saved.rest.index });
    expect(rest.sizeTokens).toBeCloseTo(planned - refused.fit.sizeTokens, 6);
    expect(Date.parse(rest.at)).toBeGreaterThanOrEqual(s.now() + HOUR);
    // No token is lost or sold twice.
    expect(s.total(armed.id)).toBeCloseTo(before, 4);
    const replay = (await s.call(`/v1/runs/${armed.id}/replay`)).body;
    expect(JSON.stringify(replay.steps)).toContain("that fits this hour");
    expect(JSON.stringify(replay.steps)).toContain(`became sale #${rest.index + 1}`);
  });

  it("never signs more than planned, and refuses a size the hour cannot take", async () => {
    const s = setup();
    const armed = await s.arm("sell all within 12 hours");
    const planned = armed.tranches[0].sizeTokens as number;
    const path = `/v1/runs/${armed.id}/tranches/0/check`;
    for (const sizeTokens of [planned * 2, 0, -5, "many"]) expect((await s.call(path, { sizeTokens })).status).toBe(400);
    s.market.h1 = 3_000;
    s.advance(10 * MIN);
    expect((await s.call(path, { sizeTokens: planned * 0.9 })).body).toMatchObject({ sign: null, outcome: { pass: false, guard: "participationCap" } });
  });

  it("counts what this exit sold in the last hour, so the limit cannot be beaten by signing twice", async () => {
    const s = setup();
    const { id } = await s.arm("sell all within 12 hours");
    s.market.h1 = 3_000;
    s.advance(10 * MIN);
    const first = (await s.call(`/v1/runs/${id}/tranches/0/check`, {})).body.fit;
    await s.call(`/v1/runs/${id}/tranches/0/check`, { sizeTokens: first.sizeTokens });
    const { rest } = (await s.call(`/v1/runs/${id}/tranches/0/record`, { signature: signature() })).body;
    // Pretend the rest is due right away: the hour is used up, so there is no second part and no way to force one.
    s.run(id).tranches.find((t) => t.index === rest.index)!.at = new Date(s.now()).toISOString();
    s.advance(2 * MIN);
    const path = `/v1/runs/${id}/tranches/${rest.index}/check`;
    const again = (await s.call(path, {})).body;
    expect(again.outcome.pass).toBe(false);
    expect(again.fit).toBeNull();
    expect((await s.call(path, { sizeTokens: first.sizeTokens })).body.outcome).toMatchObject({ pass: false, guard: "participationCap" });
    // An hour on, the share is free again.
    s.advance(HOUR);
    expect((await s.call(path, {})).body.fit.usd).toBeCloseTo(291, 0);
  });

  it("builds the mainnet swap for the part, and gives no second swap once it is signed", async () => {
    const s = setup();
    const armed = await s.arm("sell all within 12 hours", "live");
    expect(armed.mode).toBe("live");
    s.market.h1 = 3_000;
    s.advance(10 * MIN);
    const path = `/v1/runs/${armed.id}/tranches/0`;
    const refused = (await s.call(`${path}/check`, {})).body;
    expect(refused.sign).toBeNull();
    expect(s.swaps).toEqual([]);
    const ok = (await s.call(`${path}/check`, { sizeTokens: refused.fit.sizeTokens })).body;
    expect(ok.sign.kind).toBe("jupiter-swap");
    expect(s.swaps).toEqual([Math.round(refused.fit.sizeTokens * 1e6)]);
    expect((await s.call(`${path}/record`, { signature: signature() })).body.run.tranches[0]).toMatchObject({ status: "signed", sizeTokens: refused.fit.sizeTokens });
    expect((await s.call(`${path}/check`, {})).status).toBe(409);
    expect((await s.call(`${path}/check`, { sizeTokens: 1 })).status).toBe(409);
    expect(s.swaps).toHaveLength(1);
  });

  it("offers no part when something else stops the sale", async () => {
    const s = setup();
    const { id } = await s.arm("sell all within 12 hours, floor at $0.40");
    s.market.h1 = 3_000;
    s.market.price = 0.3;
    s.advance(10 * MIN);
    const body = (await s.call(`/v1/runs/${id}/tranches/0/check`, {})).body;
    expect(body.outcome.guard).toBe("minPrice");
    expect(body.fit).toBeNull();
  });

  it("puts the offer on the advice once the sale is due", async () => {
    const s = setup();
    const { id } = await s.arm("sell all within 12 hours");
    expect((await s.call(`/v1/runs/${id}/advice`)).body.advice.fit).toBeUndefined();
    s.market.h1 = 3_000;
    s.advance(10 * MIN);
    const { advice } = (await s.call(`/v1/runs/${id}/advice`)).body;
    expect(advice.cause).toBe("thinVolume");
    expect(advice.fit.usd).toBeCloseTo(291, 0);
  });

  it("keeps the rest in the wallet when no hour is left before the deadline", () => {
    const at = (minutes: number) => new Date(Date.parse(START) + minutes * MIN).toISOString();
    const run = (deadline: number, others: number[]) =>
      ({ deadline: at(deadline), tranches: [{ index: 0, at: at(0), status: "pending" }, ...others.map((m, i) => ({ index: i + 1, at: at(m), status: "pending" }))] }) as unknown as RunRecord;
    const now = Date.parse(START) + 5 * MIN;
    expect(slotForRest(run(300, []), 0, now)).toBe(at(65));
    // The hour before a later sale is free, even when this one was signed five minutes late.
    expect(slotForRest(run(300, [120]), 0, now)).toBe(at(65));
    // Another sale waits at 60, so the rest goes an hour after it.
    expect(slotForRest(run(300, [60]), 0, now)).toBe(at(120));
    expect(slotForRest(run(98, [60]), 0, now)).toBeNull();
  });
});

describe("a signed sale is always recorded", () => {
  it("records it when the market fails the checks between the signature and the record", async () => {
    const s = setup();
    const { id } = await s.arm("sell all within 12 hours, floor at $0.40");
    expect((await s.call(`/v1/runs/${id}/tranches/0/check`, {})).body.outcome.pass).toBe(true);
    const market = s.run(id);
    market.row.priceUsd = 0.1;
    if (market.market) market.market.row.priceUsd = 0.1;
    const saved = await s.call(`/v1/runs/${id}/tranches/0/record`, { signature: signature() });
    expect(saved.status).toBe(200);
    expect(s.run(id).tranches[0]!.status).toBe("signed");
  });

  it("answers a repeated record the same way, without selling or logging it twice", async () => {
    const s = setup();
    const { id } = await s.arm("sell all within 12 hours, floor at $0.40");
    await s.call(`/v1/runs/${id}/tranches/0/check`, {});
    const sig = signature();
    expect((await s.call(`/v1/runs/${id}/tranches/0/record`, { signature: sig })).status).toBe(200);
    const total = s.total(id);
    const events = s.run(id).events?.length;
    // The market now fails the checks, which no longer matter for a sale that is already recorded.
    const market = s.run(id);
    market.row.priceUsd = 0.1;
    if (market.market) market.market.row.priceUsd = 0.1;
    const again = await s.call(`/v1/runs/${id}/tranches/0/record`, { signature: sig });
    expect(again.status).toBe(200);
    expect(again.body.recorded).toBe(true);
    expect(s.total(id)).toBe(total);
    expect(s.run(id).events?.length).toBe(events);
  });

  it("still refuses a record when the last check failed", async () => {
    const s = setup();
    const { id } = await s.arm("sell all within 12 hours, floor at $0.40");
    await s.call(`/v1/runs/${id}/tranches/0/check`, {});
    s.market.price = 0.3;
    s.advance(10 * MIN);
    expect((await s.call(`/v1/runs/${id}/tranches/0/check`, {})).body.outcome.pass).toBe(false);
    expect((await s.call(`/v1/runs/${id}/tranches/0/record`, { signature: signature() })).status).toBe(409);
  });
});
