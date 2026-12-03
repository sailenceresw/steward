import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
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
  (globalThis as any).__stewardAdapters = {
    config: { ...loadConfig(), anthropicApiKey: null, enableLive: false },
    store,
    telegram: null,
    coingecko: {
      tokenPools: async () => [
        { address: "POOL", volumeH1Usd: usd(1e9, "h1"), volumeH24Usd: usd(24e9, "h24"), reserveUsd: usd(1e10, "reserve"), tokenPriceUsd: usd(prices.pool, "price"), priceChangeH1Pct: null },
      ],
      poolTradesRange: async () => ({ value: [] }),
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
  return { report, prices };
}

async function armedRun(scanId: string, holdings: ReturnType<typeof fixtureReport>["holdings"], level: (price: number) => number) {
  for (const h of holdings) {
    if (!h.curve || !h.poolAddress) continue;
    const price = h.values.price.value;
    const mandate: Mandate = { tokenMint: h.mint, sellFraction: 1, deadlineHours: 72, maxImpactBps: 500, maxParticipationPct: 25, mode: "paper", trigger: { priceBelowUsd: level(price), watchHours: 48 } };
    const r = await createRun({ scanId, mandate, ruleText: "stop loss", parsedBy: "user" }).catch(() => null);
    if (r) return { runId: r.runId, price };
  }
  throw new Error("no fixture holding could be planned");
}

describe("armed exits", () => {
  beforeEach(() => {
    delete (globalThis as any).__stewardAdapters;
  });

  it("waits while either price source is above the level, then fires, re-plans and records why", async () => {
    const { report, prices } = await setup();
    const { runId, price } = await armedRun(report.scanId, report.holdings, (p) => p * 0.8);

    prices.pool = price;
    prices.quote = price;
    let out = await tick(runId);
    expect(out.note).toMatch(/^armed:/);
    let s = await loadRun(runId);
    expect(isArmed(s)).toBe(true);
    expect(s.lastWatch?.marketPriceUsd).toBe(price);
    expect(s.fills).toHaveLength(0);

    // The chart dropped but Jupiter still pays above the level: one source is not enough.
    prices.pool = price * 0.7;
    out = await tick(runId);
    expect(out.note).toMatch(/^armed:/);

    prices.quote = price * 0.7;
    out = await tick(runId);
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
