import { beforeEach, describe, expect, it } from "vitest";
import { makeSource, sourced } from "@steward/core";
import { loadConfig, type Adapters } from "@steward/adapters";
import { buildExitReport } from "../src/report";
import { previewPlan } from "../src/plan";

const W = "9nXDunV8eNvYSVys7JSBkm2hz9Q79Q3EYeko19srVeMC";
const MINT = "CurveMint11111111111111111111111111111111111";
const at = new Date().toISOString();
const cg = makeSource("coingecko", "/test", {}, at);
const sf = makeSource("stonkfun", "/api/public/v1/tokens/x", {}, at);
const jup = makeSource("jupiter", "/swap/v2/order", {}, at);

function setup(opts: { route: boolean; status?: string; priceUsd?: number | null }) {
  const events: any[] = [];
  (globalThis as any).__stewardAdapters = {
    config: { ...loadConfig(), anthropicApiKey: null },
    store: {
      append: async (e: any) => void events.push({ ...e, created_at: at }),
      listRun: async (runId: string) => events.filter((e) => e.run_id === runId),
    },
    coingecko: {
      walletBalances: async () => [
        { mint: MINT, symbol: "CRV", name: "Curve cat", decimals: 6, coingeckoCoinId: null, tokenType: "token", balance: sourced(1000, cg, "b"), priceUsd: null, valueUsd: null },
      ],
      walletPnl: async () => new Map(),
      tokenInfo: async () => ({ symbol: "CRV", name: "Curve cat", decimals: 6, mintAuthority: null, freezeAuthority: null, honeypot: null, verified: null, gtScore: null }),
      tokenPools: async () => [],
      topHolders: async () => null,
    },
    stonkfun: {
      token: async () =>
        sourced(
          { mint: MINT, symbol: "CRV", launchpad: "raydium", status: opts.status ?? "new", graduationProgress: 42, createdAt: at, graduatedAt: null, quote: { mint: "SOL", symbol: "SOL", category: "sol" }, feeModel: null, transferFeeBps: null, priceUsd: opts.priceUsd === undefined ? 0.01 : opts.priceUsd, marketCapUsd: null, peakMarketCapUsd: null, volume24hUsd: null },
          sf,
          "data",
        ),
    },
    solana: { transferFee: async () => null },
    jupiter: {
      quoteSell: async (_m: string, tokens: number) =>
        opts.route ? sourced({ inputMint: MINT, outputMint: "USDC", inTokens: tokens, outUsd: tokens * 0.01 * (1 - tokens / 20_000), jupiterImpactPct: null, router: "metis", feeBps: 0 }, jup, "q") : null,
    },
  } as unknown as Adapters;
}

describe("tokens still on a StonkFun bonding curve", () => {
  beforeEach(() => {
    delete (globalThis as any).__stewardAdapters;
  });

  it("are priced from Jupiter's route to the curve, flagged, and have no days-to-exit", async () => {
    setup({ route: true });
    const r = await buildExitReport(W);
    expect(r.skipped).toEqual([]);
    const h = r.holdings[0];
    expect(h.poolAddress).toBeNull();
    expect(h.values.marked.value).toBeCloseTo(10);
    expect(h.values.realisable.value).toBeCloseTo(9.5);
    expect(h.values.daysToExit.value).toBeNull();
    expect(h.flags[0]).toMatchObject({ code: "bonding_curve" });
    expect(h.flags[0].text).toContain("Still on StonkFun's bonding curve (42% of the way to a pool)");
    expect(h.launch?.onBondingCurve).toBe(true);
    await expect(previewPlan(r.scanId, { tokenMint: MINT, sellFraction: 1, deadlineHours: 24, maxImpactBps: 200, maxParticipationPct: 10, mode: "paper" })).rejects.toThrow(/bonding curve/);
  });

  it("are skipped with a clear reason when Jupiter has no route to the curve", async () => {
    setup({ route: false });
    const r = await buildExitReport(W);
    expect(r.holdings).toEqual([]);
    expect(r.skipped[0].reason).toContain("Jupiter has no route to the curve yet");
  });

  it("are skipped when nobody gives a price, and graduated tokens without a pool keep the old reason", async () => {
    setup({ route: true, priceUsd: null });
    expect((await buildExitReport(W)).skipped[0].reason).toBe("no price");
    setup({ route: true, status: "graduated" });
    expect((await buildExitReport(W)).skipped[0].reason).toBe("no DEX pool on Coingecko");
  });
});
