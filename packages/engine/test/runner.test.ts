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
    coingecko: { tokenPools: async () => [pool], poolTradesRange: async () => ({ value: [] }) },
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

async function seedRun(store: FileEventStore, sizes: number[], mode: Mandate["mode"] = "paper") {
  const runId = `run-${Math.random().toString(36).slice(2)}`;
  const mandate: Mandate = { tokenMint: MINT, sellFraction: 1, deadlineHours: 48, maxImpactBps: 500, maxParticipationPct: 25, mode };
  const tranches = sizes.map((sizeTokens, index) => ({ index, at: new Date(Date.now() - 60_000).toISOString(), sizeTokens, expectedImpactBps: 0, poolAddress: "POOL" }));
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
  };
  await store.append({ run_id: runId, type: "mandate_confirmed", payload: { mandate, wallet: "W", ruleText: "test" }, position: 0 });
  await store.append({ run_id: runId, type: "plan_created", payload: { plan, context }, position: 1 });
  return runId;
}

describe("tranche runner", () => {
  beforeEach(() => {
    delete (globalThis as any).__stewardAdapters;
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
