import bs58 from "bs58";
import nacl from "tweetnacl";
import { GUARD_ORDER, type PoolTrade } from "@steward/core";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import type { FetchLike } from "../src/coingecko";
import { readEnv } from "../src/env";
import { runFills, scoreFill } from "../src/replay";
import { memoryStore } from "../src/store";

const CALM = "CalmMint111111111111111111111111111111111";
const neverFetch: FetchLike = async () => {
  throw new Error("network should not be called");
};

function setup() {
  let clock = Date.parse("2026-12-10T12:00:00.000Z");
  const store = memoryStore();
  const app = createApp({ env: { ...readEnv({}), apiKey: "", pollMs: 0 }, store, fetch: neverFetch, now: () => clock });
  const wallet = bs58.encode(nacl.sign.keyPair().publicKey);
  const post = (path: string, body: unknown) =>
    app.handle(new Request(`http://pocket.test${path}`, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }));
  const get = async (path: string) => app.handle(new Request(`http://pocket.test${path}`));
  const create = async (rule: string) =>
    (await (await post("/v1/runs", { wallet, mint: CALM, rule, mode: "judge", cluster: "devnet", holdings: [{ symbol: "CALM", mint: CALM }] })).json()).run;
  return { app, store, post, get, create, setClock: (iso: string) => (clock = Date.parse(iso)) };
}

const SIGNATURE = bs58.encode(new Uint8Array(64).fill(7));

describe("run events and the replay", () => {
  it("logs a judge run in core's event shape and replays it stage by stage", async () => {
    const s = setup();
    const run = await s.create("sell all within 6 hours");
    // Make every tranche due now, so the first one can be checked and recorded.
    s.store.update((db) => {
      for (const t of db.runs.find((r) => r.id === run.id)!.tranches) t.at = "2026-12-10T12:00:00.000Z";
    });

    expect((await s.post(`/v1/runs/${run.id}/tranches/0/check`, {})).status).toBe(200);
    expect((await s.post(`/v1/runs/${run.id}/tranches/0/record`, { signature: SIGNATURE })).status).toBe(200);
    // Recording the same tranche again does not add a second fill.
    await s.post(`/v1/runs/${run.id}/tranches/0/record`, { signature: SIGNATURE });
    await s.post(`/v1/runs/${run.id}/kill`, {});
    const held = await (await s.post(`/v1/runs/${run.id}/tranches/1/check`, {})).json();
    expect(held.outcome).toMatchObject({ pass: false, guard: "killSwitch" });

    const events = s.store.read().runs.find((r) => r.id === run.id)!.events!;
    expect(events.map((e) => e.type)).toEqual(["mandate_confirmed", "plan_created", "tranche_sent", "fill_recorded", "run_control", "guard_blocked"]);
    expect(events.map((e) => e.position)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(events.every((e) => e.run_id === run.id && typeof e.id === "string" && e.created_at)).toBe(true);
    expect(events[0]!.payload.mandate.mode).toBe("paper");

    const res = await s.get(`/v1/runs/${run.id}/replay`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.attribution).toBe("Data by Coingecko API");
    // A devnet run signs a memo: no slippage applies, and phone runs never move their schedule.
    expect(body.execution).toEqual({ slippageBps: null, slippageCeilingBps: 100, scheduleMoved: false });
    expect(body.stages.map((x: { id: string }) => x.id)).toEqual(["rule", "mandate", "plan", "checks", "fill", "score", "receipt"]);
    const stages = body.steps.map((x: { stage: string }) => x.stage);
    expect(stages).toEqual(["rule", "mandate", "plan", "checks", "fill", "score", "rule", "checks"]);

    const pass = body.steps[3];
    expect(pass.lamps.slice(0, 8).map((l: { guard: string }) => l.guard)).toEqual([...GUARD_ORDER]);
    expect(pass.lamps.slice(0, 8).every((l: { state: string }) => l.state !== "fail")).toBe(true);
    expect(body.steps[4].title).toBe("Sale #1 paper fill");
    expect(body.steps[4].link).toBe(`https://explorer.solana.com/tx/${SIGNATURE}?cluster=devnet`);
    expect(body.steps[5].lines).toEqual(["Sample data has no pool trades to compare with, so this fill has no score"]);
    expect(body.steps[6].title).toBe("Kill switch pulled");
    expect(body.steps[7].title).toBe("Sale #2 held back by Kill switch");
    expect(body.steps[7].lamps[0]).toMatchObject({ guard: "killSwitch", state: "fail" });
  });

  it("ends the log with the receipt once every tranche is signed", async () => {
    const s = setup();
    const run = await s.create("sell all within 6 hours");
    s.store.update((db) => {
      for (const t of db.runs.find((r) => r.id === run.id)!.tranches) t.at = "2026-12-10T12:00:00.000Z";
    });
    for (const t of run.tranches) {
      await s.post(`/v1/runs/${run.id}/tranches/${t.index}/check`, {});
      await s.post(`/v1/runs/${run.id}/tranches/${t.index}/record`, { signature: SIGNATURE });
    }
    const body = await (await s.get(`/v1/runs/${run.id}/replay`)).json();
    const last = body.steps.at(-1);
    expect(last.stage).toBe("receipt");
    expect(last.lines[1]).toBe("Finished: every planned sale was signed, filled on paper");
  });

  it("logs an armed run's first trigger check, not every check", async () => {
    const s = setup();
    const draft = await (await s.post("/v1/plan", { wallet: bs58.encode(nacl.sign.keyPair().publicKey), mint: CALM, rule: "sell all within 6 hours", mode: "judge", cluster: "devnet", holdings: [{ symbol: "CALM", mint: CALM }] })).json();
    const price = draft.run.row.priceUsd as number;
    const run = await s.create(`sell all of CALM if it drops below $${(price / 2).toFixed(6)}`);
    await s.app.tick();
    s.setClock("2026-12-10T12:10:00.000Z");
    await s.app.tick();
    const events = s.store.read().runs.find((r) => r.id === run.id)!.events!;
    expect(events.map((e) => e.type)).toEqual(["mandate_confirmed", "tick"]);
    const body = await (await s.get(`/v1/runs/${run.id}/replay`)).json();
    expect(body.steps.map((x: { title: string }) => x.title)).toEqual(["Rule received", "Mandate set", "Waiting for the trigger"]);
  });

  it("logs the plan made when the trigger fires", async () => {
    const s = setup();
    const draft = await (await s.post("/v1/plan", { wallet: bs58.encode(nacl.sign.keyPair().publicKey), mint: CALM, rule: "sell all within 6 hours", mode: "judge", cluster: "devnet", holdings: [{ symbol: "CALM", mint: CALM }] })).json();
    const price = draft.run.row.priceUsd as number;
    const run = await s.create(`sell all of CALM if it drops below $${(price * 2).toFixed(6)}`);
    await s.app.tick();
    const events = s.store.read().runs.find((r) => r.id === run.id)!.events!;
    expect(events.map((e) => e.type)).toEqual(["mandate_confirmed", "plan_created"]);
    expect(events[1]!.payload.triggered.reason).toMatch(/fell under/);
    const body = await (await s.get(`/v1/runs/${run.id}/replay`)).json();
    expect(body.steps[2]).toMatchObject({ stage: "plan", title: "Trigger fired: plan rebuilt", tone: "good" });
  });

  it("answers 404 for an unknown run", async () => {
    const s = setup();
    expect((await s.get("/v1/runs/nope/replay")).status).toBe(404);
  });
});

describe("scoring a fill against the pool", () => {
  const at = Date.parse("2026-12-10T12:00:00.000Z");
  const trade = (secondsBefore: number, price: number): PoolTrade => ({ ts: at / 1000 - secondsBefore, kind: "buy", tokenPriceUsd: price, tokenAmount: 100, volumeUsd: 100 * price, trader: "x" });

  it("compares the fill with trades in the two minutes before it", async () => {
    const score = await scoreFill({ tokensSold: 10, usdReceived: 9.9 }, at, 0, async () => [trade(30, 1), trade(90, 1)]);
    expect(score.note).toBeNull();
    expect(score.benchmark).toMatchObject({ windowSeconds: 120, tradeCount: 2 });
    expect(score.benchmark!.bps).toBeCloseTo(-100, 6);
  });

  it("widens to fifteen minutes, then says why there is no score", async () => {
    const wide = await scoreFill({ tokensSold: 10, usdReceived: 10 }, at, 0, async () => [trade(600, 1)]);
    expect(wide.benchmark?.windowSeconds).toBe(900);
    const none = await scoreFill({ tokensSold: 10, usdReceived: 10 }, at, 0, async () => []);
    expect(none).toEqual({ benchmark: null, note: "No other trades in the pool in the 15 minutes before this fill, so it has no score" });
    const down = await scoreFill({ tokensSold: 10, usdReceived: 10 }, at, 0, async () => {
      throw new Error("429");
    });
    expect(down.note).toBe("CoinGecko did not return the pool's trades, so this fill has no score");
  });
});

describe("fill scores for the phone", () => {
  it("lists each fill with its score or the reason it has none, through the route", async () => {
    const s = setup();
    const run = await s.create("sell all within 6 hours");
    s.store.update((db) => {
      for (const t of db.runs.find((r) => r.id === run.id)!.tranches) t.at = "2026-12-10T12:00:00.000Z";
    });
    await s.post(`/v1/runs/${run.id}/tranches/0/check`, {});
    await s.post(`/v1/runs/${run.id}/tranches/0/record`, { signature: SIGNATURE });
    const body = await (await s.get(`/v1/runs/${run.id}/fills`)).json();
    expect(body.fills).toHaveLength(1);
    // Sample data has no pool trades, so the fill says why it has no score instead of inventing one.
    expect(body.fills[0]).toMatchObject({ trancheIndex: 0, paper: true, bps: null, marketPriceUsd: null, signature: SIGNATURE });
    expect(body.fills[0].note).toMatch(/no score/);
    expect(body.averageBps).toBeNull();
    expect((await s.get(`/v1/runs/nope/fills`)).status).toBe(404);
  });

  it("averages the scored fills by dollars, ex tax, and leaves unscored ones out", () => {
    const fill = (trancheIndex: number, usdReceived: number, benchmark: unknown) => ({
      id: String(trancheIndex),
      run_id: "r",
      type: "fill_recorded" as const,
      created_at: "2026-12-10T12:00:00.000Z",
      payload: { trancheIndex, mode: "live", usdReceived, fillPriceUsd: 1, benchmark, scoreNote: benchmark ? null : "No other trades", signature: null },
    });
    const run = {
      events: [
        fill(1, 300, { bps: -40, exTaxBps: -40, fillPriceUsd: 0.996, vwapUsd: 1, tradeCount: 9, windowSeconds: 120 }),
        fill(0, 100, { bps: -400, exTaxBps: -100, taxBps: 300, fillPriceUsd: 0.96, vwapUsd: 1, tradeCount: 4, windowSeconds: 900 }),
        fill(2, 500, null),
      ],
    } as unknown as Parameters<typeof runFills>[0];
    const out = runFills(run);
    expect(out.fills.map((f) => f.trancheIndex)).toEqual([0, 1, 2]);
    expect(out.scored).toBe(2);
    expect(out.averageBps).toBeCloseTo((-100 * 100 + -40 * 300) / 400);
    expect(out.fills[2]).toMatchObject({ bps: null, note: "No other trades" });
  });
});
