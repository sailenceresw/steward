import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { makeSource, sourced, type Mandate } from "@steward/core";
import { FileEventStore, loadConfig, type Adapters } from "@steward/adapters";
import { confirmBlink, issueBlink, loadRun, prepareLive, tick } from "../src/runner";

// The supervisor must use its rules here, never a model.
delete process.env.ANTHROPIC_API_KEY;

const MINT = "So11111111111111111111111111111111111111112";
const at = new Date().toISOString();
const src = makeSource("coingecko", "/test", {}, at);
const usd = (v: number, label: string) => sourced(v, src, label, { unit: "usd", label });

/** Fake Coingecko and Jupiter around a real file store: price 1, plenty of volume, no impact. */
/** A serialized v0 transaction with the given number of required signers and empty signature slots. */
function fakeTx(signers: number) {
  return Buffer.concat([Buffer.from([signers]), Buffer.alloc(64 * signers), Buffer.from([0x80, signers, 0, 0]), Buffer.alloc(40)]).toString("base64");
}

type ChainStub = { readFill?: (sig: string) => unknown; recentSignatures?: () => string[] };

async function fakeAdapters(opts: { enableLive?: boolean; orderTransaction?: string | null; chain?: ChainStub } = {}): Promise<Adapters> {
  const store = new FileEventStore(await mkdtemp(path.join(os.tmpdir(), "steward-run-")));
  const pool = { address: "POOL", volumeH1Usd: usd(1_000_000, "h1"), volumeH24Usd: usd(24_000_000, "h24"), reserveUsd: usd(5_000_000, "reserve"), tokenPriceUsd: usd(1, "price"), priceChangeH1Pct: null };
  const quote = (tokens: number) =>
    sourced({ inputMint: MINT, outputMint: "USDC", inTokens: tokens, outUsd: tokens, jupiterImpactPct: 0, router: "test", feeBps: 0 }, makeSource("jupiter", "/order", {}, at), "outAmount", { unit: "usd", label: "quote" });
  const adapters = {
    config: { ...loadConfig(), anthropicApiKey: null, enableLive: !!opts.enableLive },
    store,
    coingecko: { tokenPools: async () => [pool], poolTradesRange: async () => ({ value: [] }), liquidityHour: async () => ({ hour: { kind: "unavailable", reason: "no liquidity data in this test" }, values: [] }),
      volumeHour: async () => ({ hour: { volumeH1Usd: null, medianHourlyVolumeUsd: null, traders: null, tradersMissing: "no trade data in this test" }, values: [] }),
    },
    jupiter: {
      quoteSell: async (_m: string, tokens: number) => quote(tokens),
      order: async () => ({ order: { transaction: opts.orderTransaction ?? null, requestId: "R", errorMessage: "no route for this size", inAmount: "0", outAmount: "0" }, fetchedAt: at }),
    },
    solana: {
      readFill: async (sig: string) => (opts.chain?.readFill ? opts.chain.readFill(sig) : null),
      recentSignatures: async () => (opts.chain?.recentSignatures ? opts.chain.recentSignatures() : []),
    },
  } as unknown as Adapters;
  (globalThis as any).__stewardAdapters = adapters;
  return adapters;
}

/** A Jupiter quote at a flat price per token. */
const priced = (price: number) => async (_m: string, tokens: number) =>
  sourced({ inputMint: MINT, outputMint: "USDC", inTokens: tokens, outUsd: tokens * price, jupiterImpactPct: 0, router: "test", feeBps: 0 }, makeSource("jupiter", "/order", {}, at), "outAmount", { unit: "usd", label: "quote" });
/** A Jupiter quote that pays $1 for a small probe and 10% less for a full tranche. */
const sizeSensitive = () => async (m: string, tokens: number) => priced(tokens > 100 ? 0.9 : 1)(m, tokens);
/** The pool at price 1 with a chosen last-hour volume. */
const poolWith = (o: { h1: number }) => async () => [
  { address: "POOL", volumeH1Usd: usd(o.h1, "h1"), volumeH24Usd: usd(o.h1 * 24, "h24"), reserveUsd: usd(5_000_000, "reserve"), tokenPriceUsd: usd(1, "price"), priceChangeH1Pct: null },
];

async function seedRun(store: FileEventStore, sizes: number[], mode: Mandate["mode"] = "paper", extra: Partial<Mandate> = {}, startInMs = -60_000, ctxExtra: Record<string, unknown> = {}) {
  const runId = `run-${Math.random().toString(36).slice(2)}`;
  const mandate: Mandate = { tokenMint: MINT, sellFraction: 1, deadlineHours: 48, maxImpactBps: 500, maxParticipationPct: 25, mode, ...extra };
  const tranches = sizes.map((sizeTokens, index) => ({ index, at: new Date(Date.now() + startInMs).toISOString(), sizeTokens, expectedImpactBps: 0, poolAddress: "POOL" }));
  const target = sizes.reduce((a, b) => a + b, 0);
  const plan = { tranches, targetTokens: target, plannedTokens: target, shortfallTokens: 0, impactCapTokens: 1e9, slotsConsidered: sizes.length, deadline: new Date(Date.now() + 86_400_000).toISOString() };
  const context = {
    wallet: "W",
    symbol: "TEST",
    decimals: 6,
    positionTokens: target,
    priceUsd: 1,
    poolAddress: "POOL",
    curve: { refPriceUsd: 1, points: [{ tokens: 1, outUsd: 1, impactBps: 0 }, { tokens: 1e6, outUsd: 1e6, impactBps: 0 }] },
    holderAlarm: false,
    profileHourlyUsd: new Array(24).fill(1_000_000),
    scanId: "S",
    evidence: [],
    ...ctxExtra,
  };
  await store.append({ run_id: runId, type: "mandate_confirmed", payload: { mandate, wallet: "W", ruleText: "test" }, position: 0 });
  await store.append({ run_id: runId, type: "plan_created", payload: { plan, context }, position: 1 });
  return runId;
}

describe("tranche runner", () => {
  beforeEach(() => {
    delete (globalThis as any).__stewardAdapters;
  });

  it("checks a held-back sale again about an hour later, not on every tick, unless forced", async () => {
    const a = await fakeAdapters();
    a.coingecko.tokenPools = poolWith({ h1: 100 }) as never;
    const runId = await seedRun(a.store as FileEventStore, [100, 100]);
    expect((await tick(runId)).note).toMatch(/blocked by participationCap/);
    expect((await tick(runId)).note).toBe("sale 1 was held back less than an hour ago; it is checked again about an hour later");
    expect((await loadRun(runId)).tranches[0].retries).toBe(1);
    expect((await tick(runId, { force: true })).note).toMatch(/blocked by participationCap/);
    expect((await loadRun(runId)).tranches[0].retries).toBe(2);
  });

  it("skips a sale under $1 and finishes the run when it was the last one", async () => {
    const a = await fakeAdapters();
    const runId = await seedRun(a.store as FileEventStore, [0.5]);
    const out = await tick(runId, { force: true });
    expect(out.note).toMatch(/under the \$1(\.00)? minimum/);
    const s = await loadRun(runId);
    expect(s.tranches[0].status).toBe("skipped");
    expect(s.finished?.reason).toBe("all tranches done");
    expect(s.fills).toHaveLength(0);
  });

  it("carries a skipped small sale into the next one", async () => {
    const a = await fakeAdapters();
    const runId = await seedRun(a.store as FileEventStore, [0.5, 100]);
    await tick(runId, { force: true });
    const s = await loadRun(runId);
    expect(s.tranches[0].status).toBe("skipped");
    expect(s.tranches[1].sizeTokens).toBeCloseTo(100.5);
    expect(s.finished).toBeNull();
  });

  it("logs a failed Jupiter order in live mode instead of returning silently", async () => {
    const a = await fakeAdapters({ enableLive: true, orderTransaction: null });
    const runId = await seedRun(a.store as FileEventStore, [100, 100], "live");
    const out = await tick(runId, { force: true });
    expect(out.note).toMatch(/Jupiter could not build the transaction/);
    const s = await loadRun(runId);
    const last = s.guardLog[s.guardLog.length - 1];
    expect(last.result.pass).toBe(false);
    expect((last.result as { guard: string }).guard).toBe("jupiterOrder");
    expect(s.tranches[0].status).toBe("blocked");
    expect(s.pendingSignature).toBeNull();
  });

  it("asks Jupiter for the fresh quote's slippage, and refuses a transaction built above the ceiling", async () => {
    const a = await fakeAdapters({ enableLive: true, orderTransaction: fakeTx(1) });
    const asked: Array<number | undefined> = [];
    const order = a.jupiter.order;
    a.jupiter.order = async (p: { slippageBps?: number }) => {
      asked.push(p.slippageBps);
      return order(p as never);
    };
    const quote = a.jupiter.quoteSell;
    a.jupiter.quoteSell = async (m: string, tokens: number, d: number, l?: string) => {
      const q = await quote(m, tokens, d, l);
      return q && { ...q, value: { ...q.value, slippageBps: 42 } };
    };
    const runId = await seedRun(a.store as FileEventStore, [100, 100], "live");
    expect((await tick(runId, { force: true })).note).toBe("transaction ready for your wallet to sign");
    expect(asked).toEqual([42]);

    // Jupiter echoing a slippage over the ceiling means the transaction is not handed over.
    const b = await fakeAdapters({ enableLive: true, orderTransaction: fakeTx(1) });
    const bOrder = b.jupiter.order;
    b.jupiter.order = async (p: never) => {
      const r = await bOrder(p);
      return { ...r, order: { ...r.order, slippageBps: 250 } };
    };
    const runB = await seedRun(b.store as FileEventStore, [100, 100], "live");
    expect((await tick(runB, { force: true })).note).toMatch(/250 bps slippage, over the 100 bps ceiling/);
    expect((await loadRun(runB)).pendingSignature).toBeNull();
  });

  it("hands a live tranche to the run wallet through a Blink and records the fill from chain", async () => {
    const landed = { signature: "SIG", slot: 1, blockTime: 1, ok: true, tokensSold: 100, usdcReceived: 99, values: [] };
    const a = await fakeAdapters({ enableLive: true, orderTransaction: fakeTx(1), chain: { readFill: (sig) => (sig === "SIG" ? landed : null) } });
    const runId = await seedRun(a.store as FileEventStore, [100, 100], "live");
    await expect(issueBlink(runId, "SOMEONE_ELSE")).rejects.toThrow(/Only the wallet/);
    const r = await issueBlink(runId, "W");
    expect("transaction" in r && r.trancheIndex).toBe(0);
    const s = await loadRun(runId);
    expect(s.lastSubmission?.via).toBe("blink");
    // The app must not build the same tranche again while the Blink transaction can still land.
    await expect(prepareLive(runId)).rejects.toThrow(/could still land/);
    const done = await confirmBlink(runId, "W", "SIG");
    expect(done.state.fills).toHaveLength(1);
    expect(done.state.fills[0].signature).toBe("SIG");
    expect(done.state.lastSubmission).toBeNull();
    expect(done.state.tranches[0].status).toBe("filled");
  });

  it("refuses a Blink when Jupiter must co-sign the order", async () => {
    const a = await fakeAdapters({ enableLive: true, orderTransaction: fakeTx(2) });
    const runId = await seedRun(a.store as FileEventStore, [100], "live");
    await expect(issueBlink(runId, "W")).rejects.toThrow(/second signature/);
  });

  it("finds a Blink sale on chain when the wallet never called back", async () => {
    const landed = { signature: "LATE", slot: 1, blockTime: 1, ok: true, tokensSold: 100, usdcReceived: 98, values: [] };
    const a = await fakeAdapters({ enableLive: true, orderTransaction: fakeTx(1), chain: { recentSignatures: () => ["OTHER", "LATE"], readFill: (sig) => (sig === "LATE" ? landed : null) } });
    const runId = await seedRun(a.store as FileEventStore, [100, 100], "live");
    await issueBlink(runId, "W");
    const out = await prepareLive(runId);
    expect(out.note).toContain("did land (LATE)");
    expect(out.state.fills[0].signature).toBe("LATE");
  });

  it("fills a normal paper sale", async () => {
    const a = await fakeAdapters();
    const runId = await seedRun(a.store as FileEventStore, [100]);
    const out = await tick(runId, { force: true });
    expect(out.note).toMatch(/paper fill recorded/);
    const s = await loadRun(runId);
    expect(s.soldTokens).toBeCloseTo(100);
    expect(s.finished?.reason).toBe("all tranches done");
  });
});

describe("guards on a live tick", () => {
  beforeEach(() => {
    delete (globalThis as any).__stewardAdapters;
  });

  // Each case changes one input the runner reads from Coingecko or Jupiter, then checks that the
  // tranche is held and the guard's reason lands in the run's log, which the Desk log shows.
  const cases: Array<{ guard: string; tweak: (a: any) => void; mandate?: Partial<Mandate>; reason: RegExp }> = [
    { guard: "priceGap", tweak: (a) => (a.jupiter.quoteSell = priced(1.05)), reason: /from Coingecko/ },
    { guard: "minPrice", tweak: () => {}, mandate: { minPriceUsd: 2 }, reason: /under the floor/ },
    { guard: "participationCap", tweak: (a) => (a.coingecko.tokenPools = poolWith({ h1: 100 })), reason: /of last hour volume/ },
    { guard: "impactCap", tweak: (a) => (a.jupiter.quoteSell = sizeSensitive()), reason: /over the limit/ },
    {
      guard: "lpPull",
      tweak: (a) => (a.coingecko.liquidityHour = async () => ({ hour: { kind: "events", addedUsd: 0, removedUsd: 2_000_000, removeEvents: 2, depthNowUsd: 3_000_000 }, values: [] })),
      reason: /40\.0% of pool depth was removed in the last hour/,
    },
    {
      guard: "participationCap",
      // Last hour volume is far above the median hour while the number of traders is not.
      tweak: (a) =>
        (a.coingecko.volumeHour = async () => ({
          hour: { volumeH1Usd: 1_000_000, medianHourlyVolumeUsd: 2_000, traders: { h1Traders: 10, h1Trades: 400, h1Complete: true, medianHourlyTraders: 50, coveredHours: 24, trades: 3000 } },
          values: [],
        })),
      reason: /capped volume budget \$2,000\.00.*volume looks concentrated in few wallets/,
    },
    {
      guard: "slippageCeiling",
      tweak: (a) => {
        const quote = a.jupiter.quoteSell;
        a.jupiter.quoteSell = async (m: string, tokens: number, d: number, l?: string) => {
          const q = await quote(m, tokens, d, l);
          return q && { ...q, value: { ...q.value, slippageBps: 150 } };
        };
      },
      reason: /slippage estimate for this sale is 150 bps, over the 100 bps ceiling/,
    },
  ];
  for (const c of cases) {
    it(`${c.guard} holds the tranche and records why`, async () => {
      const a = await fakeAdapters();
      c.tweak(a);
      const runId = await seedRun(a.store as FileEventStore, [1000, 1000], "paper", c.mandate);
      const out = await tick(runId, { force: true });
      expect(out.note).toMatch(new RegExp(`blocked by ${c.guard}`));
      const s = await loadRun(runId);
      const g = s.guardLog.at(-1)!;
      expect(g.result).toMatchObject({ pass: false, guard: c.guard });
      expect((g.result as { reason: string }).reason).toMatch(c.reason);
      expect(s.fills).toHaveLength(0);
    });
  }

  it("the kill switch stops the tick before any guard or sale", async () => {
    const a = await fakeAdapters();
    const runId = await seedRun(a.store as FileEventStore, [1000]);
    await (await import("../src/runner")).control(runId, "kill");
    expect((await tick(runId, { force: true })).note).toBe("kill switch is on");
    expect((await loadRun(runId)).fills).toHaveLength(0);
  });

  it("holds a sale on a pool that graduated from StonkFun minutes ago, and does not count it as a retry", async () => {
    const a = await fakeAdapters();
    const graduatedAt = new Date(Date.now() - 5 * 60_000).toISOString();
    const runId = await seedRun(a.store as FileEventStore, [1000, 1000], "paper", {}, -60_000, { graduatedAt });
    expect((await tick(runId, { force: true })).note).toBe("blocked by launchCooldown; will retry next tick");
    const s = await loadRun(runId);
    const g = s.guardLog.at(-1)!;
    expect(g.result).toMatchObject({ pass: false, guard: "launchCooldown" });
    expect((g.result as { reason: string }).reason).toMatch(/graduated from the StonkFun bonding curve [45] minutes ago, under the 20 minute cooldown/);
    expect(s.tranches[0].retries).toBe(0);
    expect(s.fills).toHaveLength(0);
  });

  it("lets a fired stop-loss sell inside the launch cooldown", async () => {
    const a = await fakeAdapters();
    const graduatedAt = new Date(Date.now() - 5 * 60_000).toISOString();
    const runId = await seedRun(a.store as FileEventStore, [1000, 1000], "paper", {}, -60_000, { graduatedAt });
    const events = await (a.store as FileEventStore).listRun(runId);
    const plan = events.find((e) => e.type === "plan_created")!.payload as Record<string, unknown>;
    await (a.store as FileEventStore).append({ run_id: runId, type: "plan_created", payload: { ...plan, triggered: { at: new Date().toISOString(), reason: "price fell under the stop", kind: "stop", values: [] } }, position: 2 });
    expect((await tick(runId, { force: true })).note).toMatch(/paper fill recorded/);
  });

  it("saves a pool snapshot on an idle tick, at most once per 45 minutes, for the LP pull alarm", async () => {
    const a = await fakeAdapters();
    const runId = await seedRun(a.store as FileEventStore, [1000], "paper", {}, 3 * 3_600_000);
    expect((await tick(runId)).note).toBe("nothing due yet");
    const s = await loadRun(runId);
    expect(s.lastPool).toMatchObject({ reserveUsd: 5_000_000, priceUsd: 1 });
    await tick(runId);
    const events = await (a.store as FileEventStore).listRun(runId);
    expect(events.filter((e) => e.type === "tick")).toHaveLength(1);
  });
});

describe("fill scoring", () => {
  beforeEach(() => {
    delete (globalThis as any).__stewardAdapters;
  });

  it("scores a paper fill in bps against the same-minute volume-weighted price of the pool", async () => {
    const a = await fakeAdapters();
    const now = Math.floor(Date.now() / 1000);
    // Other traders paid $1.02 in the two minutes around the sale; the paper fill gets $1.00.
    (a.coingecko as any).poolTradesRange = async () =>
      sourced([{ ts: now, kind: "buy", tokenPriceUsd: 1.02, tokenAmount: 500, volumeUsd: 510, trader: "X" }], src, "data", { label: "Pool trades" });
    const runId = await seedRun(a.store as FileEventStore, [100]);
    await tick(runId, { force: true });
    const f = (await loadRun(runId)).fills[0];
    expect(f.benchmark?.windowSeconds).toBe(120);
    expect(f.benchmark?.bps).toBeCloseTo((1 / 1.02 - 1) * 10_000, 1);
  });
});
