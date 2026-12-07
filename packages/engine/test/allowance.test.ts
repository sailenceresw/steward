import { generateKeyPairSync, sign as edSign } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import {
  allowanceFlags,
  b58encode,
  decodeTokenIx,
  makeSource,
  parseLegacyTransaction,
  sourced,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  withSignature,
  type AllowanceFlags,
  type Mandate,
} from "@steward/core";
import { executorFromSecret, FileEventStore, loadConfig, verifySolanaSignature, type Adapters } from "@steward/adapters";
import { allowanceInfo, confirmAllowance, confirmRevoke, prepareAllowance, prepareRevoke } from "../src/allowance";
import { control, loadRun, tick } from "../src/runner";

delete process.env.ANTHROPIC_API_KEY;

const MINT = "So11111111111111111111111111111111111111112";
const TOKEN_ACCOUNT = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";
const BLOCKHASH = "EkSnNWid2cvwEVnVx9aBqawnmiCNiDgp3gUdkDPTKN1N";
const at = new Date().toISOString();
const src = makeSource("coingecko", "/test", {}, at);
const usd = (v: number, label: string) => sourced(v, src, label, { unit: "usd", label });

function keypair() {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const seed = privateKey.export({ format: "der", type: "pkcs8" }).subarray(-32);
  const pub = publicKey.export({ format: "der", type: "spki" }).subarray(-32);
  return { pubkey: b58encode(pub), secret: Uint8Array.from([...seed, ...pub]), sign: (m: Uint8Array) => new Uint8Array(edSign(null, Buffer.from(m), privateKey)) };
}

const wallet = keypair();
const executorKeys = keypair();
const EXECUTOR_SECRET = JSON.stringify(Array.from(executorKeys.secret));

type Chain = { owner: string; mint: string; delegate: string | null; delegatedRaw: bigint; balanceRaw: bigint; programId: string; decimals: number };

async function fakeAdapters(o: { flags?: Partial<AllowanceFlags>; programId?: string; chain?: Partial<Chain> } = {}) {
  const store = new FileEventStore(await mkdtemp(path.join(os.tmpdir(), "steward-allow-")));
  const pool = { address: "POOL", volumeH1Usd: usd(1_000_000, "h1"), volumeH24Usd: usd(24_000_000, "h24"), reserveUsd: usd(5_000_000, "reserve"), tokenPriceUsd: usd(1, "price"), priceChangeH1Pct: null };
  const quote = (tokens: number) =>
    sourced({ inputMint: MINT, outputMint: "USDC", inTokens: tokens, outUsd: tokens, jupiterImpactPct: 0, router: "test", feeBps: 0 }, makeSource("jupiter", "/order", {}, at), "outAmount", { unit: "usd", label: "quote" });
  const chain: Chain = { owner: wallet.pubkey, mint: MINT, delegate: null, delegatedRaw: 0n, balanceRaw: 1_000_000_000n, programId: o.programId ?? TOKEN_PROGRAM_ID, decimals: 6, ...o.chain };
  const sent: string[] = [];
  const simulated: string[] = [];
  const flags = { ...allowanceFlags({ enable: "true" }), ...o.flags };
  const allowance = {
    flags,
    executor: () => executorFromSecret(EXECUTOR_SECRET),
    mintInfo: async () => ({ programId: chain.programId, decimals: chain.decimals }),
    tokenAccountFor: async () => TOKEN_ACCOUNT,
    tokenAccount: async () => ({
      onchain: { owner: chain.owner, mint: chain.mint, delegate: chain.delegate, delegatedRaw: chain.delegatedRaw, balanceRaw: chain.balanceRaw },
      programId: chain.programId,
      delegated: sourced(Number(chain.delegatedRaw) / 1e6, makeSource("solana", "getAccountInfo", { account: TOKEN_ACCOUNT }, at), "delegatedAmount", { unit: "tokens", label: "Delegated amount on chain" }),
    }),
    latestBlockhash: async () => BLOCKHASH,
    // Applies the signed instruction to the fake token account, like the cluster would.
    send: async (_c: string, b64: string) => {
      sent.push(b64);
      const p = parseLegacyTransaction(Uint8Array.from(Buffer.from(b64, "base64")));
      const d = decodeTokenIx(p.instructions[0].data);
      if (d?.kind === "approveChecked") {
        chain.delegate = p.instructions[0].accounts[2];
        chain.delegatedRaw = d.amountRaw;
      }
      if (d?.kind === "revoke") {
        chain.delegate = null;
        chain.delegatedRaw = 0n;
      }
      return b58encode(p.signatures[0]);
    },
    confirm: async () => true,
    simulate: async (_c: string, b64: string) => {
      simulated.push(b64);
      return { err: null, logs: [] };
    },
  };
  const adapters = {
    config: { ...loadConfig(), anthropicApiKey: null, enableLive: false, allowance: flags },
    store,
    coingecko: {
      tokenPools: async () => [pool],
      poolTradesRange: async () => ({ value: [] }),
      liquidityHour: async () => ({ hour: { kind: "unavailable", reason: "no liquidity data in this test" }, values: [] }),
      volumeHour: async () => ({ hour: { volumeH1Usd: null, medianHourlyVolumeUsd: null, traders: null, tradersMissing: "no trade data in this test" }, values: [] }),
    },
    jupiter: { quoteSell: async (_m: string, tokens: number) => quote(tokens) },
    solana: {},
    allowance,
  } as unknown as Adapters;
  (globalThis as any).__stewardAdapters = adapters;
  return { adapters, store, chain, sent, simulated };
}

async function seedRun(store: FileEventStore, sizes: number[], o: { deadlineMs?: number; priceUsd?: number } = {}) {
  const runId = `run-${Math.random().toString(36).slice(2)}`;
  const mandate: Mandate = { tokenMint: MINT, sellFraction: 1, deadlineHours: 48, maxImpactBps: 500, maxParticipationPct: 25, mode: "paper" };
  const tranches = sizes.map((sizeTokens, index) => ({ index, at: new Date(Date.now() - 60_000).toISOString(), sizeTokens, expectedImpactBps: 0, poolAddress: "POOL" }));
  const target = sizes.reduce((x, y) => x + y, 0);
  const plan = { tranches, targetTokens: target, plannedTokens: target, shortfallTokens: 0, impactCapTokens: 1e9, slotsConsidered: sizes.length, deadline: new Date(Date.now() + (o.deadlineMs ?? 86_400_000)).toISOString() };
  const context = {
    wallet: wallet.pubkey,
    symbol: "TEST",
    decimals: 6,
    positionTokens: target,
    priceUsd: o.priceUsd ?? 1,
    poolAddress: "POOL",
    curve: { refPriceUsd: 1, points: [{ tokens: 1, outUsd: 1, impactBps: 0 }, { tokens: 1e6, outUsd: 1e6, impactBps: 0 }] },
    holderAlarm: false,
    profileHourlyUsd: new Array(24).fill(1_000_000),
    scanId: "S",
    evidence: [],
  };
  await store.append({ run_id: runId, type: "mandate_confirmed", payload: { mandate, wallet: wallet.pubkey, ruleText: "test" }, position: 0 });
  await store.append({ run_id: runId, type: "plan_created", payload: { plan, context }, position: 1 });
  return runId;
}

/** The wallet signs the prepared transaction, as Phantom would. */
function walletSigns(b64: string) {
  const tx = Uint8Array.from(Buffer.from(b64, "base64"));
  const p = parseLegacyTransaction(tx);
  return Buffer.from(withSignature(tx, wallet.pubkey, wallet.sign(p.message))).toString("base64");
}

async function approved(sizes: number[], o: Parameters<typeof fakeAdapters>[0] = {}, seed: Parameters<typeof seedRun>[2] = {}) {
  const f = await fakeAdapters(o);
  const runId = await seedRun(f.store, sizes, seed);
  const prep = await prepareAllowance(runId);
  await confirmAllowance(runId, walletSigns(prep.transaction));
  return { ...f, runId, prep };
}

describe("allowance preview", () => {
  beforeEach(() => {
    delete (globalThis as any).__stewardAdapters;
  });

  it("builds one approveChecked for the exact mint, amount and decimals, with the executor as delegate", async () => {
    const f = await fakeAdapters();
    const runId = await seedRun(f.store, [30, 30]);
    const prep = await prepareAllowance(runId);
    const p = parseLegacyTransaction(Uint8Array.from(Buffer.from(prep.transaction, "base64")));
    expect(p.keys[0]).toBe(wallet.pubkey);
    expect(p.instructions).toHaveLength(1);
    const ix = p.instructions[0];
    expect(ix.programId).toBe(TOKEN_PROGRAM_ID);
    expect(ix.accounts).toEqual([TOKEN_ACCOUNT, MINT, executorKeys.pubkey, wallet.pubkey]);
    expect(decodeTokenIx(ix.data)).toEqual({ kind: "approveChecked", amountRaw: 60_000_000n, decimals: 6 });
    expect(prep.delegate).toBe(executorKeys.pubkey);
  });

  it("uses the Token-2022 program id for a Token-2022 mint", async () => {
    const f = await fakeAdapters({ programId: TOKEN_2022_PROGRAM_ID });
    const runId = await seedRun(f.store, [30]);
    const prep = await prepareAllowance(runId);
    const p = parseLegacyTransaction(Uint8Array.from(Buffer.from(prep.transaction, "base64")));
    expect(p.instructions[0].programId).toBe(TOKEN_2022_PROGRAM_ID);
    expect(prep.programId).toBe(TOKEN_2022_PROGRAM_ID);
  });

  it("records the allowance only after the chain shows the executor as delegate for the exact amount", async () => {
    const { runId, chain, sent } = await approved([30, 30]);
    expect(sent).toHaveLength(1);
    expect(chain.delegate).toBe(executorKeys.pubkey);
    const s = await loadRun(runId);
    expect(s.allowance).toMatchObject({ approvedRaw: "60000000", remainingRaw: "60000000", delegate: executorKeys.pubkey, programId: TOKEN_PROGRAM_ID, revoked: null, revokeNeeded: null });
  });

  it("refuses a signed transaction that changes the amount, and one not signed by the run's wallet", async () => {
    const f = await fakeAdapters();
    const runId = await seedRun(f.store, [30, 30]);
    const prep = await prepareAllowance(runId);
    const tx = Uint8Array.from(Buffer.from(prep.transaction, "base64"));
    const p = parseLegacyTransaction(tx);
    // The amount sits at the end of the message, just before the decimals byte.
    const tampered = Uint8Array.from(tx);
    tampered[tampered.length - 2] = 0x7f;
    const tp = parseLegacyTransaction(tampered);
    const signedTampered = withSignature(tampered, wallet.pubkey, wallet.sign(tp.message));
    await expect(confirmAllowance(runId, Buffer.from(signedTampered).toString("base64"))).rejects.toThrow(/amount or decimals/);
    const other = keypair();
    const wrongSigner = withSignature(tx, wallet.pubkey, other.sign(p.message));
    await expect(confirmAllowance(runId, Buffer.from(wrongSigner).toString("base64"))).rejects.toThrow(/signature is not valid/);
    expect(f.sent).toHaveLength(0);
  });

  it("refuses an allowance above STEWARD_ALLOWANCE_MAX_USD, a refused cluster flag, and a server without the flag", async () => {
    let f = await fakeAdapters();
    let runId = await seedRun(f.store, [80, 80]);
    await expect(prepareAllowance(runId)).rejects.toThrow(/STEWARD_ALLOWANCE_MAX_USD/);
    f = await fakeAdapters({ flags: allowanceFlags({ enable: "true", cluster: "mainnet" }) });
    runId = await seedRun(f.store, [30]);
    await expect(prepareAllowance(runId)).rejects.toThrow(/mainnet-beta/);
    f = await fakeAdapters({ flags: allowanceFlags({}) });
    runId = await seedRun(f.store, [30]);
    await expect(prepareAllowance(runId)).rejects.toThrow(/turned off/);
  });

  it("checks each sale on chain, simulates the executor's delegated transfer to the wallet's own account, and logs what is left", async () => {
    const { runId, simulated } = await approved([30, 30]);
    const out = await tick(runId, { force: true });
    expect(out.note).toMatch(/paper fill recorded/);
    expect(simulated).toHaveLength(1);
    const p = parseLegacyTransaction(Uint8Array.from(Buffer.from(simulated[0], "base64")));
    const ix = p.instructions[0];
    expect(decodeTokenIx(ix.data)).toEqual({ kind: "transferChecked", amountRaw: 30_000_000n, decimals: 6 });
    // source, mint, destination, authority: the output goes back to the wallet's own token account.
    expect(ix.accounts).toEqual([TOKEN_ACCOUNT, MINT, TOKEN_ACCOUNT, executorKeys.pubkey]);
    const slot = p.keys.indexOf(executorKeys.pubkey);
    expect(verifySolanaSignature(executorKeys.pubkey, p.message, p.signatures[slot])).toBe(true);
    const s = await loadRun(runId);
    expect(s.allowance?.remainingRaw).toBe("30000000");
    expect(s.allowance?.used).toEqual([expect.objectContaining({ trancheIndex: 0, amountRaw: "30000000", remainingRaw: "30000000" })]);
    expect(s.fills).toHaveLength(1);
  });

  it("refuses a sale above the remaining allowance, and one above the delegated amount on chain", async () => {
    let f = await approved([30, 30]);
    // The run already used 50 of 60, so a 30 token sale does not fit.
    await f.store.append({ run_id: f.runId, type: "delegation_used", payload: { at, trancheIndex: 9, amountRaw: "50000000", remainingRaw: "10000000" }, position: (await loadRun(f.runId)).version });
    let out = await tick(f.runId, { force: true });
    expect(out.note).toMatch(/above the remaining allowance/);
    let s = await loadRun(f.runId);
    expect((s.guardLog.at(-1)!.result as { guard: string }).guard).toBe("allowance");
    expect(s.fills).toHaveLength(0);
    expect(f.simulated).toHaveLength(0);

    f = await approved([30, 30]);
    f.chain.delegatedRaw = 20_000_000n;
    out = await tick(f.runId, { force: true });
    expect(out.note).toMatch(/above the delegated amount on chain/);
    s = await loadRun(f.runId);
    expect(s.fills).toHaveLength(0);
  });

  it("stops the executor and asks for a revoke when the run finishes", async () => {
    const f = await approved([30]);
    await tick(f.runId, { force: true });
    const s = await loadRun(f.runId);
    expect(s.finished?.reason).toBe("all tranches done");
    expect(s.allowance?.revokeNeeded?.reason).toMatch(/the run finished/);
  });

  it("stops the executor and asks for a revoke when the run is ended or aborted", async () => {
    const f = await approved([30, 30]);
    const s = await control(f.runId, "finish");
    expect(s.allowance?.revokeNeeded?.reason).toMatch(/stopped by user/);
    const g = await approved([30, 30]);
    await g.store.append({ run_id: g.runId, type: "run_finished", payload: { at, reason: "aborted by supervisor" }, position: (await loadRun(g.runId)).version });
    await tick(g.runId, { force: true });
    const t = await loadRun(g.runId);
    expect(t.allowance?.revokeNeeded?.reason).toMatch(/aborted by supervisor/);
    expect(t.allowance?.used).toHaveLength(0);
    expect(g.simulated).toHaveLength(0);
  });

  it("stops the executor and asks for a revoke at the deadline", async () => {
    const f = await approved([30, 30], {}, { deadlineMs: 2_000 });
    await new Promise((r) => setTimeout(r, 2_100));
    const out = await tick(f.runId, { force: true });
    expect(out.note).toBe("deadline reached");
    const s = await loadRun(f.runId);
    expect(s.allowance?.revokeNeeded?.reason).toMatch(/deadline/);
    expect(f.simulated).toHaveLength(0);
  });

  it("stops the executor at once when the kill switch fires; a resumed run goes on as a plain paper run without it", async () => {
    const f = await approved([30, 30]);
    let s = await control(f.runId, "kill");
    expect(s.allowance?.revokeNeeded?.reason).toBe("the kill switch is on");
    expect((await tick(f.runId, { force: true })).note).toBe("kill switch is on");
    await control(f.runId, "resume");
    const out = await tick(f.runId, { force: true });
    expect(out.note).toMatch(/paper fill recorded/);
    s = await loadRun(f.runId);
    expect(s.fills).toHaveLength(1);
    // The executor never acted again: no check, no simulation, no delegation used.
    expect(s.allowance?.used).toHaveLength(0);
    expect(f.simulated).toHaveLength(0);
    expect(s.allowance?.revokeNeeded).not.toBeNull();
  });

  it("records a revoke when the token account no longer exists", async () => {
    const f = await approved([30, 30]);
    await control(f.runId, "kill");
    const prep = await prepareRevoke(f.runId);
    f.adapters.allowance.tokenAccount = async () => null;
    const s = await confirmRevoke(f.runId, walletSigns(prep.transaction));
    expect(s.allowance?.revoked).not.toBeNull();
  });

  it("checks the dollar cap at today's price when the token has risen since the plan", async () => {
    const f = await fakeAdapters();
    // Planned at $1 (60 tokens, $60), but Jupiter now pays $3 a token: $180, over the $100 cap.
    f.adapters.jupiter.quoteSell = (async (_m: string, tokens: number) =>
      sourced({ inputMint: MINT, outputMint: "USDC", inTokens: tokens, outUsd: tokens * 3, jupiterImpactPct: 0, router: "test", feeBps: 0 }, makeSource("jupiter", "/order", {}, at), "outAmount", { unit: "usd", label: "quote" })) as never;
    const runId = await seedRun(f.store, [30, 30]);
    await expect(prepareAllowance(runId)).rejects.toThrow(/STEWARD_ALLOWANCE_MAX_USD/);
  });

  it("revokes with the wallet's signature and records it once the chain shows no delegate", async () => {
    const f = await approved([30, 30]);
    await control(f.runId, "kill");
    const prep = await prepareRevoke(f.runId);
    const p = parseLegacyTransaction(Uint8Array.from(Buffer.from(prep.transaction, "base64")));
    expect(p.instructions[0].programId).toBe(TOKEN_PROGRAM_ID);
    expect(decodeTokenIx(p.instructions[0].data)).toEqual({ kind: "revoke" });
    expect(p.instructions[0].accounts).toEqual([TOKEN_ACCOUNT, wallet.pubkey]);
    const s = await confirmRevoke(f.runId, walletSigns(prep.transaction));
    expect(f.chain.delegate).toBeNull();
    expect(s.allowance?.revoked).not.toBeNull();
  });

  it("never puts the executor key in an event, a response or the page info", async () => {
    const f = await approved([30, 30]);
    const outs: unknown[] = [f.prep, allowanceInfo()];
    outs.push(await tick(f.runId, { force: true }));
    outs.push(await control(f.runId, "kill"));
    outs.push(await prepareRevoke(f.runId));
    const events = await f.store.listRun(f.runId);
    const text = JSON.stringify([events, outs, f.adapters.allowance.executor(), f.adapters.config]);
    const secret = executorKeys.secret;
    const seed = secret.subarray(0, 32);
    for (const form of [EXECUTOR_SECRET, b58encode(secret), b58encode(seed), Buffer.from(seed).toString("hex"), Buffer.from(seed).toString("base64"), Array.from(seed).join(",")])
      expect(text).not.toContain(form);
    expect(text).toContain(executorKeys.pubkey);
  });
});
