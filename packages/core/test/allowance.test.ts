import { describe, expect, it } from "vitest";
import {
  allowanceCapCheck,
  allowanceFlags,
  allowanceStatus,
  approveCheckedIx,
  b58decode,
  b58encode,
  checkDelegatedTranche,
  checkProceedsOwner,
  checkTokenTransaction,
  compileLegacyMessage,
  COMPUTE_BUDGET_PROGRAM_ID,
  decodeTokenIx,
  executorMayAct,
  parseLegacyTransaction,
  reduceRun,
  revokeIx,
  toRawAmount,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  tokenProgramFor,
  unsignedTransaction,
  type StewardEvent,
} from "../src";

const WALLET = "6RKsroTt2NgJvyUyhUcKqANrpHwDw6eE52X9TMBsQ7WC";
const EXECUTOR = "9nXDunV8eNvYSVys7JSBkm2hz9Q79Q3EYeko19srVeMC";
const MINT = "So11111111111111111111111111111111111111112";
const ACCOUNT = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";
const BLOCKHASH = "EkSnNWid2cvwEVnVx9aBqawnmiCNiDgp3gUdkDPTKN1N";

const approve = (o: Partial<Parameters<typeof approveCheckedIx>[0]> = {}) =>
  approveCheckedIx({ programId: TOKEN_PROGRAM_ID, source: ACCOUNT, mint: MINT, delegate: EXECUTOR, owner: WALLET, amountRaw: 123_456_789n, decimals: 6, ...o });
const parsed = (ixs: ReturnType<typeof approve>[], payer = WALLET) => parseLegacyTransaction(unsignedTransaction(compileLegacyMessage(payer, ixs, BLOCKHASH)));

describe("allowance flags", () => {
  it("is off by default, on devnet, with a $100 cap", () => {
    expect(allowanceFlags({})).toEqual({ enabled: false, cluster: "devnet", maxUsd: 100, error: null });
    expect(allowanceFlags({ enable: "true", maxUsd: "25" })).toEqual({ enabled: true, cluster: "devnet", maxUsd: 25, error: null });
  });

  it("refuses mainnet unless the cluster flag is exactly mainnet-beta", () => {
    expect(allowanceFlags({ enable: "true", cluster: "mainnet-beta" }).error).toBeNull();
    for (const c of ["mainnet", "Mainnet-Beta", "testnet", "main"]) expect(allowanceFlags({ enable: "true", cluster: c }).error).toMatch(/mainnet-beta/);
    expect(allowanceFlags({ enable: "true", maxUsd: "-5" }).error).toMatch(/positive/);
  });
});

describe("approveChecked", () => {
  it("encodes the exact mint, amount, decimals and delegate for the mint's token program", () => {
    for (const programId of [TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID]) {
      const p = parsed([approve({ programId })]);
      expect(p.instructions).toHaveLength(1);
      const ix = p.instructions[0];
      expect(ix.programId).toBe(programId);
      expect(ix.accounts).toEqual([ACCOUNT, MINT, EXECUTOR, WALLET]);
      expect(decodeTokenIx(ix.data)).toEqual({ kind: "approveChecked", amountRaw: 123_456_789n, decimals: 6 });
      expect(p.keys[0]).toBe(WALLET);
      expect(p.header[0]).toBe(1);
      expect(p.writable[p.keys.indexOf(ACCOUNT)]).toBe(true);
      expect(p.writable[p.keys.indexOf(EXECUTOR)]).toBe(false);
    }
  });

  it("picks the program from the mint owner and refuses any other program", () => {
    expect(tokenProgramFor(TOKEN_PROGRAM_ID)).toBe(TOKEN_PROGRAM_ID);
    expect(tokenProgramFor(TOKEN_2022_PROGRAM_ID)).toBe(TOKEN_2022_PROGRAM_ID);
    expect(tokenProgramFor("11111111111111111111111111111111")).toBeNull();
    expect(() => approve({ programId: "11111111111111111111111111111111" })).toThrow();
  });

  it("converts tokens to base units without float error", () => {
    expect(toRawAmount(123.456789, 6)).toBe(123_456_789n);
    expect(toRawAmount(0.1 + 0.2, 6)).toBe(300_000n);
    expect(toRawAmount(1_000_000_000, 9)).toBe(1_000_000_000_000_000_000n);
    expect(toRawAmount(0, 6)).toBe(0n);
  });

  it("round-trips base58", () => {
    expect(b58encode(b58decode(EXECUTOR))).toBe(EXECUTOR);
    expect(b58decode(MINT)).toHaveLength(32);
  });
});

describe("signed transaction check", () => {
  it("accepts exactly the built instruction, with or without compute budget instructions", () => {
    expect(checkTokenTransaction(parsed([approve()]), approve(), WALLET)).toBeNull();
    const cb = { programId: COMPUTE_BUDGET_PROGRAM_ID, keys: [], data: Uint8Array.from([3, 1, 0, 0, 0, 0, 0, 0, 0]) };
    expect(checkTokenTransaction(parsed([cb, approve()]), approve(), WALLET)).toBeNull();
  });

  it("refuses another amount, decimals, mint, delegate, program, fee payer, or an extra instruction", () => {
    const want = approve();
    expect(checkTokenTransaction(parsed([approve({ amountRaw: 1n })]), want, WALLET)).toMatch(/amount or decimals/);
    expect(checkTokenTransaction(parsed([approve({ decimals: 9 })]), want, WALLET)).toMatch(/amount or decimals/);
    expect(checkTokenTransaction(parsed([approve({ mint: ACCOUNT, source: MINT })]), want, WALLET)).toMatch(/accounts/);
    expect(checkTokenTransaction(parsed([approve({ delegate: WALLET })]), want, WALLET)).toMatch(/accounts/);
    expect(checkTokenTransaction(parsed([approve({ programId: TOKEN_2022_PROGRAM_ID })]), want, WALLET)).toMatch(/different token program/);
    expect(checkTokenTransaction(parsed([approve()], EXECUTOR), want, WALLET)).toMatch(/fee payer/);
    expect(checkTokenTransaction(parsed([approve(), revokeIx({ programId: TOKEN_PROGRAM_ID, source: ACCOUNT, owner: WALLET })]), want, WALLET)).toMatch(/exactly one/);
  });

  it("refuses versioned and truncated transactions", () => {
    const tx = unsignedTransaction(compileLegacyMessage(WALLET, [approve()], BLOCKHASH));
    const versioned = Uint8Array.from(tx);
    versioned[65] |= 0x80;
    expect(() => parseLegacyTransaction(versioned)).toThrow(/versioned/);
    expect(() => parseLegacyTransaction(tx.subarray(0, tx.length - 3))).toThrow();
  });
});

describe("each sale against the allowance", () => {
  const onchain = { owner: WALLET, mint: MINT, delegate: EXECUTOR, delegatedRaw: 50_000_000n, balanceRaw: 1_000_000_000n };
  const base = { trancheRaw: 30_000_000n, remainingRaw: 60_000_000n, onchain, executor: EXECUTOR, wallet: WALLET, mint: MINT, decimals: 6 };

  it("passes a sale inside both the remaining allowance and the delegated amount on chain", () => {
    expect(checkDelegatedTranche(base)).toEqual({ ok: true });
  });

  it("refuses a sale above the remaining allowance", () => {
    expect(checkDelegatedTranche({ ...base, remainingRaw: 20_000_000n })).toEqual({ ok: false, reason: "the sale of 30 tokens is above the remaining allowance of 20" });
  });

  it("refuses a sale above the delegated amount on chain, a lost delegate, a foreign account and an unread account", () => {
    expect(checkDelegatedTranche({ ...base, trancheRaw: 55_000_000n })).toMatchObject({ ok: false, reason: expect.stringMatching(/delegated amount on chain/) });
    expect(checkDelegatedTranche({ ...base, onchain: { ...onchain, delegate: null } })).toMatchObject({ ok: false, reason: expect.stringMatching(/no longer the delegate/) });
    expect(checkDelegatedTranche({ ...base, onchain: { ...onchain, owner: EXECUTOR } })).toMatchObject({ ok: false, reason: expect.stringMatching(/not owned/) });
    expect(checkDelegatedTranche({ ...base, onchain: null })).toMatchObject({ ok: false, reason: expect.stringMatching(/could not be read/) });
  });

  it("only lets proceeds go to the wallet, and caps the allowance in dollars", () => {
    expect(checkProceedsOwner(WALLET, WALLET)).toBeNull();
    expect(checkProceedsOwner(EXECUTOR, WALLET)).toMatch(/does not own/);
    expect(allowanceCapCheck(99, 100)).toBeNull();
    expect(allowanceCapCheck(101, 100)).toMatch(/STEWARD_ALLOWANCE_MAX_USD/);
  });
});

describe("executor stops with the run", () => {
  const now = new Date().toISOString();
  const later = new Date(Date.now() + 86_400_000).toISOString();
  let n = 0;
  const ev = (type: StewardEvent["type"], payload: unknown): StewardEvent => ({ id: `e${n}`, run_id: "R", type, payload, created_at: new Date(Date.now() + n++).toISOString() });
  const base = () => [
    ev("mandate_confirmed", { mandate: { tokenMint: MINT, mode: "paper" }, wallet: WALLET }),
    ev("plan_created", { plan: { tranches: [], targetTokens: 60, deadline: later }, context: {} }),
    ev("delegation_approved", { at: now, cluster: "devnet", mint: MINT, programId: TOKEN_PROGRAM_ID, tokenAccount: ACCOUNT, delegate: EXECUTOR, decimals: 6, amountRaw: "60000000", signature: "S" }),
  ];

  it("may act while the run is live, and tracks what is left", () => {
    const s = reduceRun("R", [...base(), ev("delegation_used", { at: now, trancheIndex: 0, amountRaw: "20000000", remainingRaw: "40000000" })]);
    expect(executorMayAct(s, now)).toEqual({ ok: true });
    expect(s.allowance?.remainingRaw).toBe("40000000");
    expect(allowanceStatus(s, now)).toBe("active");
  });

  it("stops on finish, abort, deadline and kill switch", () => {
    const finished = reduceRun("R", [...base(), ev("run_finished", { at: now, reason: "all tranches done" })]);
    expect(executorMayAct(finished, now)).toEqual({ ok: false, reason: "the executor stopped because the run finished (all tranches done)" });
    const aborted = reduceRun("R", [...base(), ev("run_finished", { at: now, reason: "aborted by supervisor" })]);
    expect(executorMayAct(aborted, now)).toMatchObject({ ok: false, reason: expect.stringMatching(/aborted by supervisor/) });
    const late = new Date(Date.parse(later) + 1000).toISOString();
    expect(executorMayAct(reduceRun("R", base()), late)).toMatchObject({ ok: false, reason: expect.stringMatching(/deadline passed/) });
    const killed = reduceRun("R", [...base(), ev("run_control", { at: now, action: "kill" })]);
    expect(executorMayAct(killed, now)).toMatchObject({ ok: false, reason: expect.stringMatching(/kill switch/) });
    expect(allowanceStatus(killed, now)).toBe("revoke_needed");
  });

  it("stays stopped after a kill switch is released, until revoked", () => {
    const s = reduceRun("R", [...base(), ev("run_control", { at: now, action: "kill" }), ev("delegation_revoke_needed", { at: now, reason: "the kill switch is on" }), ev("run_control", { at: now, action: "resume" })]);
    expect(executorMayAct(s, now)).toMatchObject({ ok: false, reason: expect.stringMatching(/kill switch/) });
    expect(allowanceStatus(s, now)).toBe("revoke_needed");
    const r = reduceRun("R", [...base(), ev("delegation_revoke_needed", { at: now, reason: "x" }), ev("delegation_revoked", { at: now, signature: "T" })]);
    expect(allowanceStatus(r, now)).toBe("revoked");
    expect(executorMayAct(r, now)).toEqual({ ok: false, reason: "the allowance was revoked" });
  });
});
