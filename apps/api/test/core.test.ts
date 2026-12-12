import nacl from "tweetnacl";
import bs58 from "bs58";
import { describe, expect, it } from "vitest";
import { defaultGuards, guardChain, planExit, volumeConcentration, type Candle } from "@steward/core";
import { ImpactCurve } from "@steward-pocket/desk";
import { createApp } from "../src/app";
import { asCoreLiquidity, coreMandate, planWithCore, runChecks, volumeHour, PAPER_PRICE_NOTE } from "../src/checks";
import { mapTraderTrades } from "../src/coingecko";
import { readEnv } from "../src/env";
import { assembleRow, fixtureCatalog, hourlyForPlan, quotesFor } from "../src/market";
import { memoryStore, type RunRecord } from "../src/store";

const NOW = Date.parse("2026-12-07T12:00:00.000Z");

function appFor() {
  const store = memoryStore();
  const app = createApp({
    env: { ...readEnv({}), apiKey: "", dailyBudget: 250, pollMs: 0 },
    store,
    fetch: async () => {
      throw new Error("network should not be called");
    },
    now: () => NOW,
    genesis: async () => ({ holds: false, mints: [], reason: "devnet" }),
    drip: null,
  });
  return { app, store };
}

async function post(app: ReturnType<typeof createApp>, path: string, body: unknown) {
  return app.handle(new Request(`http://pocket.test${path}`, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }));
}

const wallet = () => bs58.encode(nacl.sign.keyPair().publicKey);

function ruleFor(symbol: string) {
  return `sell all of ${symbol} within 24 hours, never lose more than 2% to impact`;
}

/** The guard context core would get for a stored run, built here independently of the server. */
function coreContext(run: RunRecord, index: number) {
  const tranche = run.tranches.find((t) => t.index === index)!;
  return {
    mandate: coreMandate(run.mandate),
    trancheIndex: index,
    sizeTokens: tranche.sizeTokens,
    now: new Date(NOW).toISOString(),
    deadline: run.deadline,
    trancheUsd: tranche.sizeTokens * run.row.priceUsd,
    probePriceUsd: run.row.priceUsd,
    marketPriceUsd: run.row.priceUsd,
    freshImpactBps: new ImpactCurve(run.quotes, run.row.impactSource).impactAt(tranche.sizeTokens),
    lastHourVolumeUsd: run.row.volumeH1Usd,
    liquidity: asCoreLiquidity(run.liquidity),
    volume: run.volume ?? undefined,
    holderAlarm: run.row.holder?.flagged ?? false,
    alarmAcknowledged: false,
    killSwitch: false,
    effectiveMaxImpactBps: run.mandate.maxImpactBps,
    effectiveMaxParticipationPct: run.mandate.maxParticipationPct,
  };
}

describe("one brain: the phone server plans and checks with @steward/core", () => {
  for (const parts of fixtureCatalog()) {
    const symbol = parts.meta.symbol;

    it(`${symbol}: the plan is core's plan`, async () => {
      const { app } = appFor();
      const res = await post(app, "/v1/plan", { wallet: wallet(), mint: parts.mint, rule: ruleFor(symbol), mode: "judge", cluster: "devnet", holdings: [{ symbol, mint: parts.mint }] });
      expect(res.status).toBe(200);
      const body = await res.json();
      const row = { ...assembleRow(parts), quoteRank: 0, exitRank: 0, harderThanQuote: false };
      const impact = new ImpactCurve(quotesFor(parts), row.impactSource);
      const expected = planExit({
        mandate: coreMandate(body.run.mandate),
        positionTokens: row.balanceTokens,
        priceUsd: row.priceUsd,
        impact,
        profile: { hourlyUsd: hourlyForPlan(row, parts.candles).hourlyUsd, samples: [], dailyUsd: 0, busiestHours: [] },
        now: new Date(NOW).toISOString(),
        poolAddress: row.poolAddress ?? "",
      });
      expect(body.run.deadline).toBe(expected.deadline);
      expect(body.run.tranches.map((t: { at: string; sizeTokens: number; expectedImpactBps: number }) => [t.at, t.sizeTokens, t.expectedImpactBps])).toEqual(
        expected.tranches.map((t) => [t.at, t.sizeTokens, t.expectedImpactBps]),
      );
      // The phone still gets its expected proceeds per tranche.
      for (const t of body.run.tranches) expect(t.expectedOutUsd).toBeCloseTo(impact.proceedsUsd(t.sizeTokens), 9);
    });

    it(`${symbol}: the check is core's decision, in core's order`, async () => {
      const { app, store } = appFor();
      const created = await (await post(app, "/v1/runs", { wallet: wallet(), mint: parts.mint, rule: ruleFor(symbol), mode: "judge", cluster: "devnet", holdings: [{ symbol, mint: parts.mint }] })).json();
      const run = store.read().runs.find((r) => r.id === created.run.id)!;
      const index = run.tranches[0]!.index;
      const expected = guardChain(defaultGuards)(coreContext(run, index));
      const checked = await (await post(app, `/v1/runs/${run.id}/tranches/${index}/check`, {})).json();
      expect(checked.outcome.pass).toBe(expected.result.pass);
      if (!expected.result.pass) {
        expect(checked.outcome.guard).toBe(expected.result.guard);
        expect(checked.outcome.reason).toBe(expected.result.reason);
      }
      expect(checked.outcome.trail.map((e: { guard: string; pass: boolean }) => [e.guard, e.pass])).toEqual(expected.trail.map((e) => [e.guard, e.pass]));
      expect(checked.outcome.trail.map((e: { guard: string }) => e.guard)).toEqual(defaultGuards.slice(0, expected.trail.length).map((g) => g.name));
    });
  }

  it("CALM passes all eight checks and signs a devnet memo", async () => {
    const { app } = appFor();
    const calm = fixtureCatalog()[0]!;
    const created = await (await post(app, "/v1/runs", { wallet: wallet(), mint: calm.mint, rule: ruleFor("CALM"), mode: "judge", cluster: "devnet", holdings: [{ symbol: "CALM", mint: calm.mint }] })).json();
    const checked = await (await post(app, `/v1/runs/${created.run.id}/tranches/${created.run.tranches[0].index}/check`, {})).json();
    expect(checked.outcome.pass).toBe(true);
    expect(checked.outcome.trail).toHaveLength(8);
    expect(checked.outcome.trail.find((e: { guard: string }) => e.guard === "priceGap").detail).toBe(PAPER_PRICE_NOTE);
    expect(checked.sign.kind).toBe("devnet-memo");
  });

  it("THIN is still blocked by the LP pull alarm", async () => {
    const { app } = appFor();
    const thin = fixtureCatalog()[1]!;
    const created = await (await post(app, "/v1/runs", { wallet: wallet(), mint: thin.mint, rule: ruleFor("THIN"), mode: "judge", cluster: "devnet", holdings: [{ symbol: "THIN", mint: thin.mint }] })).json();
    const checked = await (await post(app, `/v1/runs/${created.run.id}/tranches/${created.run.tranches[0].index}/check`, {})).json();
    expect(checked.outcome.pass).toBe(false);
    expect(checked.outcome.guard).toBe("lpPull");
    expect(checked.outcome.action).toBe("block");
    expect(checked.outcome.reason).toMatch(/23\.8%/);
    expect(checked.sign).toBeNull();
  });
});

describe("checks module", () => {
  const base = {
    mandate: { tokenMint: "m", sellFraction: 1, deadlineHours: 24, maxImpactBps: 200, maxParticipationPct: 10, mode: "paper" as const },
    trancheIndex: 0,
    sizeTokens: 10,
    trancheUsd: 10,
    now: "2026-12-07T12:00:00.000Z",
    deadline: "2026-12-08T12:00:00.000Z",
    probePriceUsd: 1,
    marketPriceUsd: 1,
    freshImpactBps: 50,
    lastHourVolumeUsd: 1_000,
    holderAlarm: false,
    alarmAcknowledged: false,
    killSwitch: false,
    effectiveMaxImpactBps: 200,
    effectiveMaxParticipationPct: 10,
  };

  it("marks a check that could not run as unavailable, not as a plain pass", () => {
    const out = runChecks({ ...base, liquidity: { kind: "unavailable", reason: "CoinGecko did not return liquidity events for this pool" } }, false);
    expect(out.pass).toBe(true);
    const lp = out.trail.find((e) => e.guard === "lpPull")!;
    expect(lp.unavailable).toBe(true);
    expect(lp.detail).toMatch(/check unavailable/);
    expect(out.trail.filter((e) => e.unavailable)).toHaveLength(1);
  });

  it("reads trades for the volume check and caps the plan when volume looks concentrated", () => {
    const nowMs = NOW;
    const nowSec = Math.floor(nowMs / 1000);
    // 24 quiet hours at $100 with 10 traders each, then a last hour of $2,000 from the same 2 wallets.
    const candles: Candle[] = Array.from({ length: 24 }, (_, i) => [nowSec - (25 - i) * 3600, 1, 1, 1, 1, 100]);
    const data = [] as Array<{ attributes: { block_timestamp: string; tx_from_address: string } }>;
    for (let h = 1; h < 24; h++) for (let w = 0; w < 10; w++) data.push({ attributes: { block_timestamp: new Date(nowMs - h * 3_600_000 - (w + 1) * 60_000).toISOString(), tx_from_address: `w${h}-${w}` } });
    for (let i = 0; i < 40; i++) data.push({ attributes: { block_timestamp: new Date(nowMs - (i + 1) * 60_000).toISOString(), tx_from_address: i % 2 ? "a" : "b" } });
    const trades = mapTraderTrades({ data, meta: {} });
    expect(trades.complete).toBe(true);
    const volume = volumeHour({ volumeH1Usd: 2_000, candles, trades, nowMs });
    expect(volumeConcentration(volume).status).toBe("flag");

    const impact = new ImpactCurve([{ inTokens: 1, outUsd: 1 }, { inTokens: 1_000_000, outUsd: 990_000 }], "paper-reserve");
    const input = {
      mandate: { tokenMint: "m", sellFraction: 1, deadlineHours: 24, maxImpactBps: 200, maxParticipationPct: 10, mode: "judge" as const },
      positionTokens: 100_000,
      priceUsd: 1,
      impact,
      hourlyUsd: new Array<number>(24).fill(2_000),
      now: new Date(nowMs).toISOString(),
      poolAddress: "p",
    };
    const capped = planWithCore({ ...input, volume });
    const open = planWithCore({ ...input, volume: null });
    expect(capped.volumeCheck?.status).toBe("flag");
    // 10% of the $100 median hour, not of $2,000.
    expect(Math.max(...capped.tranches.map((t) => t.sizeTokens))).toBeCloseTo(10, 6);
    expect(Math.max(...open.tranches.map((t) => t.sizeTokens))).toBeCloseTo(200, 6);
  });

  it("says why the volume check is unavailable when trades are missing", () => {
    const volume = volumeHour({ volumeH1Usd: 100, candles: [], trades: null, nowMs: NOW });
    const check = volumeConcentration(volume);
    expect(check.status).toBe("unavailable");
    expect(check.detail).toMatch(/volume share limit still applies/);
  });
});

describe("check names", () => {
  it("are the same on the Sign screen as in the Replay and the Desk log", async () => {
    const { GUARD_LABELS: phone } = await import("@steward-pocket/desk");
    const { GUARD_LABELS: log } = await import("@steward/core");
    for (const [guard, name] of Object.entries(phone)) expect(log[guard]).toBe(name);
  });
});
