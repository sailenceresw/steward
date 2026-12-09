import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { isArmed, makeSource, sourced } from "@steward/core";
import { FileEventStore, loadConfig, type Adapters } from "@steward/adapters";
import { fixtureReport } from "../../evals/src/grounding";
import { createLadder, ladderProblems } from "../src/ladder";
import { loadWalletExit } from "../src/wallet-exit";
import { loadRun, tick } from "../src/runner";

delete process.env.ANTHROPIC_API_KEY;

const at = new Date().toISOString();
const src = makeSource("coingecko", "/test", {}, at);
const usd = (v: number, label: string) => sourced(v, src, label, { unit: "usd", label });

async function setup() {
  const store = new FileEventStore(await mkdtemp(path.join(os.tmpdir(), "steward-ladder-")));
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
      poolOhlcvHourly: async () => sourced([], src, "ohlcv_list", { label: "Hourly pool candles" }),
      // A fired rung sells at once when its first sale falls in the current hour, which depends on the
      // time of day. These two reads are the LP-pull and volume guards that sale calls.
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
  return { report, prices };
}

describe("take-profit ladder", () => {
  beforeEach(() => {
    delete (globalThis as any).__stewardAdapters;
  });

  it("rejects rungs under the price, out of order, over 100% in total, and a stop above the price", () => {
    const ok = [{ priceAboveUsd: 1.5, sellPct: 25 }, { priceAboveUsd: 2, sellPct: 25 }];
    expect(ladderProblems({ rungs: ok, stopBelowUsd: 0.8 }, 1)).toEqual([]);
    expect(ladderProblems({ rungs: [] }, 1)[0]).toContain("at least one rung");
    expect(ladderProblems({ rungs: [{ priceAboveUsd: 0.9, sellPct: 10 }] }, 1)[0]).toContain("above the current price");
    expect(ladderProblems({ rungs: [ok[1], ok[0]] }, 1)).toContain("rung prices must go up from one rung to the next");
    expect(ladderProblems({ rungs: [{ priceAboveUsd: 1.5, sellPct: 60 }, { priceAboveUsd: 2, sellPct: 50 }] }, 1)[0]).toContain("more than all of it");
    expect(ladderProblems({ rungs: ok, stopBelowUsd: 1.2 }, 1)[0]).toContain("stop must sit under");
  });

  it("arms one run per rung in one group, and only the rungs the price has cleared fire", async () => {
    const { report, prices } = await setup();
    const h = report.holdings.find((x) => x.curve && x.poolAddress)!;
    const price = h.values.price.value as number;
    const { groupId, runIds } = await createLadder({
      scanId: report.scanId,
      mint: h.mint,
      rungs: [
        { priceAboveUsd: price * 1.5, sellPct: 25 },
        { priceAboveUsd: price * 2, sellPct: 25 },
        { priceAboveUsd: price * 3, sellPct: 50 },
      ],
      stopBelowUsd: price * 0.5,
      watchHours: 72,
      deadlineHours: 24,
      maxImpactBps: 500,
      maxParticipationPct: 25,
      mode: "paper",
    });
    const g = (await loadWalletExit(groupId))!;
    expect(g.runs.map((r) => r.priority?.rank)).toEqual([1, 2, 3]);
    expect(g.runs.map((r) => r.mandate?.sellFraction)).toEqual([0.25, 0.25, 0.5]);
    expect(g.runs.every((r) => isArmed(r) && r.mandate?.trigger?.priceBelowUsd === price * 0.5)).toBe(true);

    prices.pool = price * 2.2;
    prices.quote = price * 2.1;
    const notes = [];
    for (const id of runIds) notes.push((await tick(id)).note);
    expect(notes[0]).toMatch(/^trigger fired: price rose above/);
    expect(notes[1]).toMatch(/^trigger fired: price rose above/);
    expect(notes[2]).toMatch(/^armed:/);
    // Each rung sells its own share of the position from the report.
    const r1 = await loadRun(runIds[0]);
    expect(r1.plan!.targetTokens / r1.context!.positionTokens).toBeCloseTo(0.25, 6);
  });
});
