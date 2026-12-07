import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isArmed, makeSource, reduceRun, sourced, watchEndsAt, type Mandate, type StewardEvent } from "@steward/core";
import { FileEventStore, loadConfig, type Adapters } from "@steward/adapters";
import { fixtureReport } from "../../evals/src/grounding";
import { createRun } from "../src/plan";
import { loadRun, tick } from "../src/runner";

delete process.env.ANTHROPIC_API_KEY;

const at = new Date().toISOString();
const src = makeSource("coingecko", "/test", {}, at);
const usd = (v: number, label: string) => sourced(v, src, label, { unit: "usd", label });

/** The fixture report in a file store, with a pool price and a Jupiter price the test can move. */
async function setup() {
  const store = new FileEventStore(await mkdtemp(path.join(os.tmpdir(), "steward-trigger-")));
  const report = fixtureReport();
  const prices = { pool: 0, quote: 0 };
  const candles: number[][] = [];
  const dev = { wallet: "DevWa11et1111111111111111111111111111111111" as string | null, trades: [] as any[] };
  (globalThis as any).__stewardAdapters = {
    config: { ...loadConfig(), anthropicApiKey: null, enableLive: false },
    store,
    telegram: null,
    coingecko: {
      tokenPools: async () => [
        { address: "POOL", volumeH1Usd: usd(1e9, "h1"), volumeH24Usd: usd(24e9, "h24"), reserveUsd: usd(1e10, "reserve"), tokenPriceUsd: usd(prices.pool, "price"), priceChangeH1Pct: null },
      ],
      poolTradesRange: async () => ({ value: [] }),
      poolOhlcvHourly: async () => sourced(candles, src, "ohlcv_list", { label: "Hourly pool candles" }),
      tokenInfo: async () => ({ developerAddress: sourced(dev.wallet, src, "developer_address", { label: "Creator wallet" }) }),
      walletTrades: async () => ({ ...sourced(dev.trades, src, "data", { label: "Wallet DEX trades" }), more: false }),
      // The fired trigger sells on the next tick. These two reads are the LP-pull and volume guards.
      liquidityHour: async () => ({ hour: { kind: "unavailable", reason: "no liquidity data in this test" }, values: [] }),
      volumeHour: async () => ({ hour: { volumeH1Usd: null, medianHourlyVolumeUsd: null, traders: null, tradersMissing: "no trade data in this test" }, values: [] }),
    },
    jupiter: {
      quoteSell: async (mint: string, tokens: number) =>
        sourced({ inputMint: mint, outputMint: "USDC", inTokens: tokens, outUsd: tokens * prices.quote, jupiterImpactPct: 0, router: "test", feeBps: 0 }, makeSource("jupiter", "/order", {}, at), "outAmount", {
          unit: "usd",
          label: "quote",
        }),
    },
  } as unknown as Adapters;
  await store.append({ run_id: report.scanId, type: "report_built", payload: report });
  return { report, prices, candles, dev };
}

async function armedRun(scanId: string, holdings: ReturnType<typeof fixtureReport>["holdings"], level: (price: number) => number, make?: (price: number) => Mandate["trigger"]) {
  for (const h of holdings) {
    if (!h.curve || !h.poolAddress) continue;
    const price = h.values.price.value;
    const mandate: Mandate = { tokenMint: h.mint, sellFraction: 1, deadlineHours: 72, maxImpactBps: 500, maxParticipationPct: 25, mode: "paper", trigger: make ? make(price) : { priceBelowUsd: level(price), watchHours: 48 } };
    const r = await createRun({ scanId, mandate, ruleText: "stop loss", parsedBy: "user" }).catch(() => null);
    if (r) return { runId: r.runId, price };
  }
  throw new Error("no fixture holding could be planned");
}

/**
 * The scheduler checks an armed run about once an hour, however often it ticks. Each check here runs
 * an hour after the last, on a fake clock.
 */
let clock = Date.now();
function hourlyTick(runId: string) {
  clock += 3_600_000;
  vi.setSystemTime(clock);
  return tick(runId);
}
beforeEach(() => {
  // The clock only moves forward: the file store never stamps an event earlier than the last one.
  vi.useFakeTimers({ toFake: ["Date"] });
  clock += 3_600_000;
  vi.setSystemTime(clock);
});
afterEach(() => vi.useRealTimers());

describe("armed exits", () => {
  beforeEach(() => {
    delete (globalThis as any).__stewardAdapters;
  });

  it("waits while either price source is above the level, then fires, re-plans and records why", async () => {
    const { report, prices } = await setup();
    const { runId, price } = await armedRun(report.scanId, report.holdings, (p) => p * 0.8);

    prices.pool = price;
    prices.quote = price;
    let out = await hourlyTick(runId);
    expect(out.note).toMatch(/^armed:/);
    let s = await loadRun(runId);
    expect(isArmed(s)).toBe(true);
    expect(s.lastWatch?.marketPriceUsd).toBe(price);
    expect(s.fills).toHaveLength(0);

    // The chart dropped but Jupiter still pays above the level: one source is not enough.
    prices.pool = price * 0.7;
    out = await hourlyTick(runId);
    expect(out.note).toMatch(/^armed:/);

    prices.quote = price * 0.7;
    out = await hourlyTick(runId);
    expect(out.note).toMatch(/^trigger fired: price fell under/);
    s = await loadRun(runId);
    expect(isArmed(s)).toBe(false);
    expect(s.triggered?.reason).toContain("Jupiter");
    // The new plan starts this hour and its deadline counts from the trigger.
    const hourStart = Math.floor(Date.now() / 3_600_000) * 3_600_000;
    expect(Date.parse(s.plan!.deadline)).toBe(hourStart + 72 * 3_600_000);
    expect(s.context!.priceUsd).toBeCloseTo(price * 0.7);
  });

  it("does nothing while the kill switch is on", async () => {
    const { report, prices } = await setup();
    const { runId, price } = await armedRun(report.scanId, report.holdings, (p) => p * 2);
    prices.pool = price;
    prices.quote = price;
    await (await import("../src/runner")).control(runId, "kill");
    expect((await tick(runId)).note).toBe("kill switch is on");
  });
});

describe("take profit and trailing stop", () => {
  beforeEach(() => {
    delete (globalThis as any).__stewardAdapters;
  });

  it("takes profit once both prices clear the level", async () => {
    const { report, prices } = await setup();
    const { runId, price } = await armedRun(report.scanId, report.holdings, () => 0, (p) => ({ priceAboveUsd: p * 1.5, priceBelowUsd: p * 0.5, watchHours: 48 }));
    prices.pool = price * 1.6;
    prices.quote = price * 1.4;
    expect((await hourlyTick(runId)).note).toMatch(/^armed:/);
    prices.quote = price * 1.55;
    expect((await hourlyTick(runId)).note).toMatch(/^trigger fired: price rose above the take-profit level/);
  });

  it("measures a trailing stop from the highest hourly close since arming, even between checks", async () => {
    const { report, prices, candles } = await setup();
    const { runId, price } = await armedRun(report.scanId, report.holdings, () => 0, () => ({ trailingPct: 20, watchHours: 48 }));
    prices.pool = price;
    prices.quote = price;
    expect((await hourlyTick(runId)).note).toMatch(/^armed:/);
    expect((await loadRun(runId)).lastWatch?.peakUsd).toBe(price);

    // The price ran to 2x between checks and came back to 1.7x: 15% off the high, not yet 20%.
    // Candles open on the hour; the one for this hour covers the moment the run was armed.
    const hourS = Math.floor(Date.now() / 3_600_000) * 3600;
    candles.push([hourS - 7200, price * 3, price * 3, price * 3, price * 3, 1], [hourS, price, price * 2.1, price, price * 2, 1]);
    prices.pool = price * 1.7;
    prices.quote = price * 1.7;
    expect((await hourlyTick(runId)).note).toMatch(/^armed:/);
    expect((await loadRun(runId)).lastWatch!.peakUsd! / price).toBeCloseTo(2, 6);

    // The candles are gone but the high is kept from the last check.
    candles.length = 0;
    prices.pool = price * 1.59;
    prices.quote = price * 1.58;
    expect((await hourlyTick(runId)).note).toMatch(/^trigger fired: price fell 20% from its high/);
  });
});

describe("creator wallet trigger", () => {
  beforeEach(() => {
    delete (globalThis as any).__stewardAdapters;
  });

  it("waits while the creator has not sold, fires once it sells past the line, and names the transaction", async () => {
    const { report, dev } = await setup();
    const { runId } = await armedRun(report.scanId, report.holdings, () => 0, () => ({ onDevSell: true, watchHours: 48 }));
    const mint = (await loadRun(runId)).mandate!.tokenMint;
    const sell = (usd: number, tx: string) => ({ ts: Math.floor(Date.now() / 1000), txHash: tx, pool: "POOL", dex: "x", fromMint: mint, toMint: "USDC", fromAmount: 10, toAmount: usd, priceFromUsd: usd / 10, priceToUsd: 1, volumeUsd: usd });

    expect((await hourlyTick(runId)).note).toBe("armed: the creator wallet has not sold since arming");
    dev.trades.push(sell(30, "SMALL"));
    expect((await hourlyTick(runId)).note).toBe("armed: the creator wallet sold $30.00 since arming, under the $100.00 line");
    dev.trades.push({ ...sell(500, "BIGSALE1234"), ts: Math.floor(Date.now() / 1000) + 60 });
    const out = await hourlyTick(runId);
    const fired = "trigger fired: the creator wallet DevW…1111 sold $530.00 of it in 2 swaps since the run was armed, latest BIGSALE1…";
    expect(out.note.slice(0, fired.length)).toBe(fired);
  });

  it("never fires when Coingecko names no creator wallet", async () => {
    const { report, dev } = await setup();
    dev.wallet = null;
    const { runId } = await armedRun(report.scanId, report.holdings, () => 0, () => ({ onDevSell: true, watchHours: 48 }));
    expect((await hourlyTick(runId)).note).toBe("armed: the creator wallet could not be checked");
  });
});

describe("watch window", () => {
  it("ends at creation plus the watch hours, and an armed run stops being armed once finished", () => {
    const e = (n: number, type: StewardEvent["type"], payload: unknown): StewardEvent => ({ id: String(n), run_id: "R", type, payload, created_at: `2026-12-01T00:00:0${n}.000Z` });
    const mandate = { tokenMint: "M", sellFraction: 1, deadlineHours: 6, maxImpactBps: 200, maxParticipationPct: 10, mode: "paper", trigger: { priceBelowUsd: 1, watchHours: 24 } };
    const plan = { tranches: [], targetTokens: 1, plannedTokens: 1, shortfallTokens: 0, deadline: "2026-12-01T06:00:00.000Z" };
    const events = [e(1, "mandate_confirmed", { mandate, wallet: "W" }), e(2, "plan_created", { plan, context: {} })];
    const s = reduceRun("R", events);
    expect(watchEndsAt(s)).toBe("2026-12-02T00:00:01.000Z");
    expect(isArmed(s)).toBe(true);
    expect(isArmed(reduceRun("R", [...events, e(3, "run_finished", { at: "x", reason: "watch ended without the trigger firing" })]))).toBe(false);
  });
});
