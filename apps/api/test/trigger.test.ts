import bs58 from "bs58";
import nacl from "tweetnacl";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import type { FetchLike } from "../src/coingecko";
import { readEnv } from "../src/env";
import { memoryStore } from "../src/store";
import { armWatch, creatorSales, decide, developerOf, mapWalletTrades, TRIGGER_CHECK_MS } from "../src/trigger";

const CALM = "CalmMint111111111111111111111111111111111";
const neverFetch: FetchLike = async () => {
  throw new Error("network should not be called");
};

function setup(startIso = "2026-12-09T12:00:00.000Z") {
  let clock = Date.parse(startIso);
  const pushed: Array<{ title: string; data?: { runId: string; autosign: boolean } }> = [];
  const app = createApp({
    env: { ...readEnv({}), apiKey: "", pollMs: 0 },
    store: memoryStore(),
    fetch: neverFetch,
    now: () => clock,
    push: async (_token, title, _body, data) => {
      pushed.push({ title, data });
    },
  });
  const address = bs58.encode(nacl.sign.keyPair().publicKey);
  const post = (path: string, body: unknown) =>
    app.handle(new Request(`http://pocket.test${path}`, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }));
  const get = async (path: string) => (await app.handle(new Request(`http://pocket.test${path}`))).json();
  const arm = async (rule: string, path = "/v1/runs") =>
    (await post(path, { wallet: address, mint: CALM, rule, mode: "judge", cluster: "devnet", holdings: [{ symbol: "CALM", mint: CALM }] })).json();
  return { app, address, pushed, post, get, arm, advance: (ms: number) => (clock += ms) };
}

async function calmPrice(): Promise<number> {
  const s = setup();
  const draft = await s.arm("sell all within 6 hours", "/v1/plan");
  return draft.run.row.priceUsd;
}

describe("armed exits on the proxy", () => {
  it("arms a stop-loss with no tranches, then plans and alerts with the run id when it fires", async () => {
    const price = await calmPrice();
    const s = setup();
    await s.post("/v1/devices", { wallet: s.address, pushToken: "ExponentPushToken[test]" });
    const created = await s.arm(`sell all of CALM if it drops below $${(price * 2).toFixed(4)}`);
    expect(created.run.mandate.trigger.priceBelowUsd).toBeCloseTo(price * 2, 4);
    expect(created.run.tranches).toEqual([]);
    expect(created.run.watch.armPriceUsd).toBe(price);
    expect(created.run.watch.firedAt).toBeUndefined();

    await s.app.tick();
    const run = (await s.get(`/v1/runs/${created.run.id}`)).run;
    expect(run.watch.firedAt).toBeTruthy();
    expect(run.watch.kind).toBe("stop");
    expect(run.tranches.length).toBeGreaterThan(0);
    expect(run.tranches[0].status).toBe("pending");
    const { alerts } = await s.get(`/v1/alerts?wallet=${s.address}`);
    expect(alerts[0]).toMatchObject({ kind: "due", runId: created.run.id, title: "CALM exit triggered" });
    expect(alerts[0].body).toMatch(/fell under/);
    // One alert for the fire, not a second "tranche is due" for the same tranche.
    expect(alerts.filter((a: { kind: string }) => a.kind === "due")).toHaveLength(1);
    expect(s.pushed[0]).toEqual({ title: "CALM exit triggered", data: { runId: created.run.id, autosign: true } });
  });

  it("does not open the wallet when the trigger fires before tranche 1's hour, and alerts again when it is due", async () => {
    const price = await calmPrice();
    // Find a start time where the plan made at the fire puts tranche 1 in a later, busier hour.
    let s: ReturnType<typeof setup> | null = null;
    let run: any = null;
    for (let h = 0; h < 24 && !s; h++) {
      const t = setup(`2026-12-09T${String(h).padStart(2, "0")}:20:00.000Z`);
      await t.post("/v1/devices", { wallet: t.address, pushToken: "ExponentPushToken[test]" });
      const created = await t.arm(`sell all if it drops below ${(price * 2).toFixed(4)}, within 6 hours`);
      await t.app.tick();
      const r = (await t.get(`/v1/runs/${created.run.id}`)).run;
      if (Date.parse(r.tranches[0].at) > Date.parse(r.watch.firedAt)) {
        s = t;
        run = r;
      }
    }
    expect(s).not.toBeNull();
    const { alerts } = await s!.get(`/v1/alerts?wallet=${s!.address}`);
    expect(alerts).toHaveLength(1);
    expect(alerts[0].kind).toBe("fired");
    expect(alerts[0].body).toMatch(/Tranche 1 is planned for \d\d:\d\d UTC/);
    expect(s!.pushed[0]!.data).toEqual({ runId: run.id, autosign: false });
    expect(run.tranches[0].alertedDue).toBeUndefined();

    s!.advance(Date.parse(run.tranches[0].at) - Date.parse(run.watch.firedAt) + 1_000);
    await s!.app.tick();
    const after = (await s!.get(`/v1/alerts?wallet=${s!.address}`)).alerts;
    expect(after[0]).toMatchObject({ kind: "due", title: "CALM tranche is due", runId: run.id });
  });

  it("stays armed while the price is above the stop, checks again after five minutes, and ends with the watch", async () => {
    const price = await calmPrice();
    const s = setup();
    const created = await s.arm(`sell all if it drops below $${(price / 2).toFixed(6)}, watch for 1 hour`);
    await s.app.tick();
    let run = (await s.get(`/v1/runs/${created.run.id}`)).run;
    expect(run.tranches).toEqual([]);
    expect(run.watch.firedAt).toBeUndefined();
    expect(run.watch.note).toMatch(/against a stop/);
    const first = run.watch.checkedAt;

    s.advance(60_000);
    await s.app.tick();
    run = (await s.get(`/v1/runs/${created.run.id}`)).run;
    expect(run.watch.checkedAt).toBe(first);

    s.advance(TRIGGER_CHECK_MS);
    await s.app.tick();
    run = (await s.get(`/v1/runs/${created.run.id}`)).run;
    expect(run.watch.checkedAt).not.toBe(first);

    s.advance(2 * 3_600_000);
    await s.app.tick();
    run = (await s.get(`/v1/runs/${created.run.id}`)).run;
    expect(run.watch.endedAt).toBeTruthy();
    expect(run.tranches).toEqual([]);
    const { alerts } = await s.get(`/v1/alerts?wallet=${s.address}`);
    expect(alerts[0]).toMatchObject({ kind: "blocked", title: "CALM watch ended" });
  });

  it("reads the price to turn a take-profit multiple into a level", async () => {
    const price = await calmPrice();
    const s = setup();
    const draft = await s.arm("take profit at 2x", "/v1/plan");
    expect(draft.kind).toBe("plan");
    expect(draft.run.mandate.trigger.priceAboveUsd).toBeCloseTo(price * 2, 4);
    expect(draft.run.defaultsUsed).toContain("sell within a day once it fires");
  });

  it("does not check a killed run", async () => {
    const price = await calmPrice();
    const s = setup();
    const created = await s.arm(`sell all if it drops below $${(price * 2).toFixed(4)}`);
    await s.post(`/v1/runs/${created.run.id}/kill`, {});
    await s.app.tick();
    const run = (await s.get(`/v1/runs/${created.run.id}`)).run;
    expect(run.watch.checkedAt).toBeNull();
    expect(run.tranches).toEqual([]);
  });
});

describe("trigger decisions", () => {
  const armedAt = "2026-12-09T12:00:00.000Z";
  const w = armWatch({ trailingPct: 10, watchHours: 24 }, 1, Date.parse(armedAt));

  it("fires a trailing stop from the high in the candles, only when both prices are under it", () => {
    const seen = { marketPriceUsd: 1.05, probePriceUsd: 1.04, closes: [1.1, 1.2], devSale: null };
    const d = decide({ trailingPct: 10, watchHours: 24 }, w, seen);
    expect(d.peakUsd).toBe(1.2);
    expect(d.fire).toBe(true);
    expect(d.kind).toBe("trailing");
    expect(decide({ trailingPct: 10, watchHours: 24 }, w, { ...seen, probePriceUsd: null }).fire).toBe(false);
    expect(decide({ trailingPct: 10, watchHours: 24 }, w, { ...seen, probePriceUsd: 1.1 }).fire).toBe(false);
  });

  it("keeps the high from earlier checks", () => {
    const d = decide({ trailingPct: 10, watchHours: 24 }, { ...w, peakUsd: 2 }, { marketPriceUsd: 1.5, probePriceUsd: 1.5, closes: [], devSale: null });
    expect(d.peakUsd).toBe(2);
    expect(d.fire).toBe(true);
  });

  it("counts only the creator's sells of this token since arming", () => {
    const dev = "Dev1111111111111111111111111111111111111111";
    const trade = (ts: string, fromMint: string, usd: number) => ({
      attributes: { block_timestamp: ts, tx_hash: `tx${ts}`, from_token_address: fromMint, to_token_address: "USDC", from_token_amount: "10", to_token_amount: "1", volume_in_usd: String(usd) },
    });
    const trades = mapWalletTrades({
      data: [trade("2026-12-09T11:00:00Z", CALM, 900), trade("2026-12-09T12:30:00Z", CALM, 250), trade("2026-12-09T12:40:00Z", "OTHER", 5000), { attributes: { ...trade("2026-12-09T12:50:00Z", CALM, 999).attributes, is_anomalous: true } }],
    });
    const sale = creatorSales(trades, CALM, dev, armedAt);
    expect(sale.usd).toBe(250);
    expect(sale.trades).toBe(1);
    const d = decide({ onDevSell: true, watchHours: 24 }, w, { marketPriceUsd: null, probePriceUsd: null, closes: [], devSale: sale });
    expect(d.fire).toBe(true);
    expect(d.kind).toBe("dev");
    expect(developerOf({ data: { attributes: { developer_address: dev } } })).toBe(dev);
    expect(developerOf({ data: { attributes: { developer_address: null } } })).toBeNull();
  });
});
