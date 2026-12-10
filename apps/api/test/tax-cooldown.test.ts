import bs58 from "bs58";
import nacl from "tweetnacl";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import type { FetchLike } from "../src/coingecko";
import { readEnv } from "../src/env";
import { assembleRow, fixtureCatalog } from "../src/market";
import { memoryStore, type RunRecord } from "../src/store";
import { parseStonkToken, withStonkLaunch } from "../src/stonkfun";
import { parseTransferFee, TransferFees } from "../src/tax";

const RPC = readEnv({}).mainnetRpc;
const TAX = "TaxMint11111111111111111111111111111111111";
const START = "2026-12-10T12:00:00.000Z";

/** jsonParsed getAccountInfo for a Token-2022 mint, shaped like the RPC answer. */
function mintAccount(bps: number | null, opts: { maximumFee?: number; decimals?: number; newer?: { epoch: number; bps: number } } = {}) {
  const decimals = opts.decimals ?? 6;
  const fee = (b: number, epoch: number) => ({ epoch, maximumFee: opts.maximumFee ?? 10 ** 18, transferFeeBasisPoints: b });
  const extensions = bps === null ? [] : [{ extension: "transferFeeConfig", state: { olderTransferFee: fee(bps, 700), newerTransferFee: opts.newer ? fee(opts.newer.bps, opts.newer.epoch) : null } }];
  return { context: { slot: 1 }, value: { data: { parsed: { info: { decimals, extensions }, type: "mint" }, program: bps === null ? "spl-token" : "spl-token-2022" } } };
}

describe("Token-2022 transfer tax", () => {
  it("reads a 5% fee, a cap, and a scheduled change only from its epoch", () => {
    expect(parseTransferFee({ result: null }, null)).toBeNull();
    expect(parseTransferFee(mintAccount(null), 800)).toBeNull();
    expect(parseTransferFee(mintAccount(500), 800)).toEqual({ bps: 500, maxFeeTokens: 10 ** 12 });
    expect(parseTransferFee(mintAccount(500, { maximumFee: 2_000_000, decimals: 6 }), 800)).toEqual({ bps: 500, maxFeeTokens: 2 });
    expect(parseTransferFee(mintAccount(0), 800)).toBeNull();
    const scheduled = mintAccount(500, { newer: { epoch: 900, bps: 100 } });
    expect(parseTransferFee(scheduled, 899)?.bps).toBe(500);
    expect(parseTransferFee(scheduled, 900)?.bps).toBe(100);
  });

  it("caches a read per mint and calls a failed read unknown, not zero", async () => {
    let calls = 0;
    const ok: FetchLike = async (_url, init) => {
      calls += 1;
      const { method } = JSON.parse(String(init.body));
      return { status: 200, body: { jsonrpc: "2.0", id: 1, result: method === "getAccountInfo" ? mintAccount(500) : { epoch: 800 } } };
    };
    const fees = new TransferFees(ok, RPC, () => 0);
    expect(await fees.read(TAX)).toEqual({ fee: { bps: 500, maxFeeTokens: 10 ** 12 }, known: true });
    await fees.read(TAX);
    expect(calls).toBe(1);

    const down = new TransferFees(async () => ({ status: 503, body: {} }), RPC, () => 0);
    expect(await down.read(TAX)).toEqual({ fee: null, known: false });
  });

  it("takes a 5% tax out of the real sell value once and moves the haircut with it", () => {
    const calm = fixtureCatalog().find((p) => p.mint.startsWith("Calm"))!;
    const plain = assembleRow(calm);
    const none = assembleRow({ ...calm, transferFee: { fee: null, known: true } });
    const taxed = assembleRow({ ...calm, transferFee: { fee: { bps: 500, maxFeeTokens: null }, known: true } });
    const unknown = assembleRow({ ...calm, transferFee: { fee: null, known: false } });
    expect(plain).not.toHaveProperty("transferTaxBps");
    expect(none).toMatchObject({ transferTaxBps: 0, transferTaxUsd: 0, realisableUsd: plain.realisableUsd });
    expect(unknown).toMatchObject({ transferTaxBps: null, realisableUsd: plain.realisableUsd });
    expect(taxed.transferTaxBps).toBe(500);
    expect(taxed.realisableUsd!).toBeCloseTo(plain.realisableUsd! * 0.95, 6);
    expect(taxed.transferTaxUsd!).toBeCloseTo(plain.realisableUsd! * 0.05, 6);
    expect(taxed.haircutBps!).toBeGreaterThan(plain.haircutBps!);
  });
});

/** CoinGecko, Solana RPC and StonkFun for one made-up mint, enough to show, plan and check it. */
function market(o: { taxBps: number | null; graduatedMinutesAgo: number | null; clock: () => number }): FetchLike {
  const hour = Math.floor(Date.parse(START) / 1000 / 3600) * 3600;
  return async (url, init) => {
    const u = String(url);
    if (u === RPC) {
      const { method } = JSON.parse(String(init.body));
      return { status: 200, body: { jsonrpc: "2.0", id: 1, result: method === "getAccountInfo" ? mintAccount(o.taxBps) : { epoch: 800 } } };
    }
    if (u.startsWith("https://stonkfun.xyz/")) {
      if (o.graduatedMinutesAgo === null) return { status: 404, body: { error: { code: "not_found" } } };
      const graduatedAt = new Date(o.clock() - o.graduatedMinutesAgo * 60_000).toISOString();
      return { status: 200, body: { data: { token: { mint: TAX, symbol: "TAX", status: "graduated", graduatedAt, transferFee: { bps: o.taxBps ?? 0 } } } } };
    }
    if (u.includes(`/tokens/${TAX}/pools`)) {
      return {
        status: 200,
        body: { data: [{ attributes: { address: "TaxPoo1111111111111111111111111111111111111", name: "TAX / SOL", base_token_price_usd: "0.5", reserve_in_usd: "400000", volume_usd: { h1: "20000", h24: "480000" } }, relationships: { base_token: { data: { id: `solana_${TAX}` } }, dex: { data: { id: "raydium-cpmm" } } } }] },
      };
    }
    if (u.includes(`/tokens/${TAX}/info`)) return { status: 200, body: { data: { attributes: { symbol: "TAX", name: "Taxed", decimals: 6, mint_authority: null, freeze_authority: null, is_honeypot: "false" } } } };
    if (u.includes("/ohlcv/")) return { status: 200, body: { data: { attributes: { ohlcv_list: Array.from({ length: 48 }, (_, i) => [hour - i * 3600, 0.5, 0.5, 0.5, 0.5, 20000]) } } } };
    if (u.includes("top_holders")) return { status: 200, body: { data: { attributes: { holders: [] } } } };
    return { status: 404, body: {} };
  };
}

function live(o: { taxBps: number | null; graduatedMinutesAgo: number | null }) {
  let clock = Date.parse(START);
  const store = memoryStore();
  const pushed: string[] = [];
  const app = createApp({
    env: { ...readEnv({}), apiKey: "test-key", pollMs: 0, dailyBudget: 3000 },
    store,
    fetch: market({ ...o, clock: () => clock }),
    now: () => clock,
    push: async (_t, title) => {
      pushed.push(title);
    },
  });
  const address = bs58.encode(nacl.sign.keyPair().publicKey);
  const post = async (path: string, body: unknown) =>
    (await app.handle(new Request(`http://pocket.test${path}`, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }))).json();
  const get = async (path: string) => (await app.handle(new Request(`http://pocket.test${path}`))).json();
  const plan = (path: "/v1/plan" | "/v1/runs", rule = "sell all within 6 hours") =>
    post(path, { wallet: address, mint: TAX, rule, mode: "judge", cluster: "devnet", holdings: [{ symbol: "TAX", mint: TAX }] });
  return { app, store, address, pushed, post, get, plan, advance: (ms: number) => (clock += ms) };
}

describe("a 5% tax token end to end", () => {
  it("returns transferTaxBps on the token and nets the tax out of every tranche", async () => {
    const free = live({ taxBps: null, graduatedMinutesAgo: null });
    const taxed = live({ taxBps: 500, graduatedMinutesAgo: null });
    const a = await free.get(`/v1/tokens/${TAX}?wallet=${free.address}&mode=judge`);
    const b = await taxed.get(`/v1/tokens/${TAX}?wallet=${taxed.address}&mode=judge`);
    expect(a.row.transferTaxBps).toBe(0);
    expect(b.row.transferTaxBps).toBe(500);
    expect(b.row.realisableUsd).toBeCloseTo(a.row.realisableUsd * 0.95, 4);
    expect(b.launch).toBeNull();

    const pa = await free.plan("/v1/plan");
    const pb = await taxed.plan("/v1/plan");
    expect(pb.run.tranches.length).toBe(pa.run.tranches.length);
    expect(pb.run.tranches.length).toBeGreaterThan(0);
    pb.run.tranches.forEach((t: { expectedOutUsd: number; sizeTokens: number }, i: number) => {
      expect(t.sizeTokens).toBeCloseTo(pa.run.tranches[i].sizeTokens, 6);
      expect(t.expectedOutUsd).toBeCloseTo(pa.run.tranches[i].expectedOutUsd * 0.95, 6);
    });
  });
});

describe("StonkFun launch cooldown", () => {
  it("pauses a sale on a pool that graduated 10 minutes ago, alerts once, and lets it go after 20 minutes", async () => {
    const s = live({ taxBps: 100, graduatedMinutesAgo: 10 });
    const token = await s.get(`/v1/tokens/${TAX}?wallet=${s.address}&mode=judge`);
    expect(token.launch).toMatchObject({ stage: "graduated", launchpad: "StonkFun", venue: "raydium-cpmm" });
    expect(token.launch.note).toMatch(/^Launched on StonkFun and graduated on 2026-12-10 at 11:50 UTC\./);

    const created = await s.plan("/v1/runs");
    expect(created.run.launch.graduatedAt).toBe("2026-12-10T11:50:00.000Z");
    const id = created.run.id;
    const held = await s.post(`/v1/runs/${id}/tranches/0/check`, {});
    expect(held.outcome).toMatchObject({ pass: false, guard: "launchCooldown", action: "pause" });
    expect(held.outcome.reason).toMatch(/graduated from the StonkFun bonding curve 10 minutes ago, under the 20 minute cooldown/);
    expect(held.sign).toBeNull();
    const order = held.outcome.trail.map((e: { guard: string }) => e.guard);
    expect(order).toEqual(["killSwitch", "deadline", "priceGap", "minPrice", "launchCooldown"]);
    const after = (await s.get(`/v1/runs/${id}`)).run;
    expect(after.tranches[0].status).toBe("pending");
    expect(after.tranches[0].blockReason).toMatch(/launch|cooldown|StonkFun/);

    await s.post("/v1/devices", { wallet: s.address, pushToken: "ExponentPushToken[test]" });
    await s.app.tick();
    s.advance(60_000);
    await s.app.tick();
    expect(s.pushed.filter((t) => t === "TAX tranche waits for the launch cooldown")).toHaveLength(1);

    s.advance(10 * 60_000);
    const later = await s.post(`/v1/runs/${id}/tranches/0/check`, {});
    const cooldown = later.outcome.trail.find((e: { guard: string }) => e.guard === "launchCooldown");
    expect(cooldown).toMatchObject({ pass: true, detail: "pool graduated 21 minutes ago" });
    expect(later.outcome.guard).not.toBe("launchCooldown");
  });

  it("lets a fired stop or trailing stop sell through the cooldown, and adds no check for other coins", async () => {
    const s = live({ taxBps: null, graduatedMinutesAgo: 10 });
    const created = await s.plan("/v1/runs");
    s.store.update((db) => {
      const r = db.runs.find((x) => x.id === created.run.id) as RunRecord;
      r.watch = { armedAt: START, armPriceUsd: 0.5, endsAt: "2026-12-20T00:00:00.000Z", peakUsd: 0.6, checkedAt: START, note: null, marketPriceUsd: 0.4, probePriceUsd: 0.4, firedAt: START, kind: "trailing", reason: "fell 20% from the high" };
    });
    const out = await s.post(`/v1/runs/${created.run.id}/tranches/0/check`, {});
    const cooldown = out.outcome.trail.find((e: { guard: string }) => e.guard === "launchCooldown");
    expect(cooldown).toMatchObject({ pass: true });
    expect(cooldown.detail).toMatch(/a stop-loss fired, so the sale goes ahead/);

    const plain = live({ taxBps: null, graduatedMinutesAgo: null });
    const run = await plain.plan("/v1/runs");
    const checked = await plain.post(`/v1/runs/${run.run.id}/tranches/0/check`, {});
    expect(checked.outcome.trail.some((e: { guard: string }) => e.guard === "launchCooldown")).toBe(false);
  });

  it("lays StonkFun's record over CoinGecko's launch stage and keeps it when StonkFun is silent", () => {
    const cg = { stage: "graduated" as const, launchpad: "Raydium LaunchLab", venue: "raydium-cpmm", note: "from CoinGecko" };
    const rec = parseStonkToken({ mint: TAX, status: "graduated", graduatedAt: "2026-12-10T00:41:12.954Z", transferFee: { bps: 100 } })!;
    expect(rec.transferFeeBps).toBe(100);
    expect(withStonkLaunch(cg, { launch: rec, known: true }, "")).toMatchObject({ launchpad: "StonkFun", graduatedAt: "2026-12-10T00:41:12.954Z", venue: "raydium-cpmm" });
    expect(withStonkLaunch(cg, { launch: null, known: true }, "")).toBe(cg);
    expect(withStonkLaunch(cg, { launch: null, known: false }, "")).toBe(cg);
    expect(withStonkLaunch(null, { launch: { ...rec, status: "aboutToGraduate", graduatedAt: null }, known: true }, "")).toMatchObject({ stage: "curve", launchpad: "StonkFun" });
  });
});
