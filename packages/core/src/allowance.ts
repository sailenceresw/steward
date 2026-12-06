import type { RunState } from "./events";
import type { Sourced } from "./types";

/**
 * Scoped allowance, devnet preview. The user's wallet signs one SPL approveChecked for the exact
 * mint, amount and decimals, with the Steward executor as delegate. The executor then checks every
 * sale against the delegated amount on chain and simulates it before the sale is recorded. Only the
 * owner's wallet can revoke, so whenever the run stops the executor stops too and the run asks for a
 * revoke. Everything here is pure: transactions are built and parsed as bytes; nothing is sent.
 */

export const TOKEN_PROGRAM_ID = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const TOKEN_2022_PROGRAM_ID = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
export const COMPUTE_BUDGET_PROGRAM_ID = "ComputeBudget111111111111111111111111111111";
export const ALLOWANCE_DEFAULT_MAX_USD = 100;

/** SPL Token instruction tags. Token-2022 uses the same tags for these. */
export const TOKEN_IX = { revoke: 5, transferChecked: 12, approveChecked: 13 } as const;

export type AllowanceCluster = "devnet" | "mainnet-beta";

export type AllowanceFlags = {
  enabled: boolean;
  cluster: AllowanceCluster;
  maxUsd: number;
  /** Set when a flag has a value that is refused. Allowance runs do not start while it is set. */
  error: string | null;
};

/**
 * Reads the allowance flags. Off unless STEWARD_ENABLE_ALLOWANCE is "true". The cluster is devnet
 * unless STEWARD_ALLOWANCE_CLUSTER is exactly "mainnet-beta"; any other value is refused.
 */
export function allowanceFlags(env: { enable?: string | null; cluster?: string | null; maxUsd?: string | null }): AllowanceFlags {
  const enabled = env.enable?.trim() === "true";
  const rawCluster = env.cluster?.trim() || "devnet";
  const rawMax = env.maxUsd?.trim();
  const n = rawMax ? Number(rawMax) : ALLOWANCE_DEFAULT_MAX_USD;
  const maxOk = Number.isFinite(n) && n > 0;
  const maxUsd = maxOk ? n : ALLOWANCE_DEFAULT_MAX_USD;
  if (rawCluster !== "devnet" && rawCluster !== "mainnet-beta")
    return { enabled, cluster: "devnet", maxUsd, error: "STEWARD_ALLOWANCE_CLUSTER must be devnet, or exactly mainnet-beta; allowance runs are refused until it is" };
  if (!maxOk) return { enabled, cluster: rawCluster, maxUsd, error: "STEWARD_ALLOWANCE_MAX_USD must be a positive number of dollars" };
  return { enabled, cluster: rawCluster, maxUsd, error: null };
}

// ---------- base58 ----------

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

export function b58encode(bytes: Uint8Array): string {
  let n = 0n;
  for (const b of bytes) n = n * 256n + BigInt(b);
  let out = "";
  while (n > 0n) {
    out = B58[Number(n % 58n)] + out;
    n /= 58n;
  }
  for (const b of bytes) {
    if (b !== 0) break;
    out = "1" + out;
  }
  return out;
}

export function b58decode(s: string): Uint8Array {
  let n = 0n;
  for (const c of s) {
    const i = B58.indexOf(c);
    if (i < 0) throw new Error("not base58");
    n = n * 58n + BigInt(i);
  }
  const bytes: number[] = [];
  while (n > 0n) {
    bytes.unshift(Number(n % 256n));
    n /= 256n;
  }
  for (const c of s) {
    if (c !== "1") break;
    bytes.unshift(0);
  }
  return Uint8Array.from(bytes);
}

export function isPubkey(s: unknown): s is string {
  if (typeof s !== "string" || s.length < 32 || s.length > 44) return false;
  try {
    return b58decode(s).length === 32;
  } catch {
    return false;
  }
}

// ---------- amounts ----------

/** Tokens to base units, rounded down, without going through a float multiply. */
export function toRawAmount(tokens: number, decimals: number): bigint {
  if (!Number.isFinite(tokens) || tokens <= 0) return 0n;
  const [i, f = ""] = tokens.toFixed(Math.min(decimals + 4, 20)).split(".");
  return BigInt(i + (f + "0".repeat(decimals)).slice(0, decimals));
}

export function fromRawAmount(raw: bigint | string, decimals: number): number {
  return Number(BigInt(raw)) / 10 ** decimals;
}

function u64le(n: bigint): number[] {
  if (n < 0n || n > 0xffffffffffffffffn) throw new Error("amount out of range");
  const out: number[] = [];
  for (let i = 0; i < 8; i++) out.push(Number((n >> BigInt(8 * i)) & 0xffn));
  return out;
}

function readU64le(b: Uint8Array, at: number): bigint {
  let n = 0n;
  for (let i = 7; i >= 0; i--) n = (n << 8n) | BigInt(b[at + i]);
  return n;
}

// ---------- instructions ----------

export type AccountMeta = { pubkey: string; isSigner: boolean; isWritable: boolean };
export type Ix = { programId: string; keys: AccountMeta[]; data: Uint8Array };

/** The token program that owns a mint, or null when it is neither SPL Token nor Token-2022. */
export function tokenProgramFor(mintOwner: string | null | undefined): string | null {
  return mintOwner === TOKEN_PROGRAM_ID || mintOwner === TOKEN_2022_PROGRAM_ID ? mintOwner : null;
}

function assertTokenProgram(id: string) {
  if (!tokenProgramFor(id)) throw new Error("not a token program");
}

/** approveChecked: source (writable), mint, delegate, owner (signer). */
export function approveCheckedIx(o: { programId: string; source: string; mint: string; delegate: string; owner: string; amountRaw: bigint; decimals: number }): Ix {
  assertTokenProgram(o.programId);
  return {
    programId: o.programId,
    keys: [
      { pubkey: o.source, isSigner: false, isWritable: true },
      { pubkey: o.mint, isSigner: false, isWritable: false },
      { pubkey: o.delegate, isSigner: false, isWritable: false },
      { pubkey: o.owner, isSigner: true, isWritable: false },
    ],
    data: Uint8Array.from([TOKEN_IX.approveChecked, ...u64le(o.amountRaw), o.decimals]),
  };
}

/** revoke: source (writable), owner (signer). */
export function revokeIx(o: { programId: string; source: string; owner: string }): Ix {
  assertTokenProgram(o.programId);
  return {
    programId: o.programId,
    keys: [
      { pubkey: o.source, isSigner: false, isWritable: true },
      { pubkey: o.owner, isSigner: true, isWritable: false },
    ],
    data: Uint8Array.from([TOKEN_IX.revoke]),
  };
}

/** transferChecked: source (writable), mint, destination (writable), authority (signer). */
export function transferCheckedIx(o: { programId: string; source: string; mint: string; destination: string; authority: string; amountRaw: bigint; decimals: number }): Ix {
  assertTokenProgram(o.programId);
  return {
    programId: o.programId,
    keys: [
      { pubkey: o.source, isSigner: false, isWritable: true },
      { pubkey: o.mint, isSigner: false, isWritable: false },
      { pubkey: o.destination, isSigner: false, isWritable: true },
      { pubkey: o.authority, isSigner: true, isWritable: false },
    ],
    data: Uint8Array.from([TOKEN_IX.transferChecked, ...u64le(o.amountRaw), o.decimals]),
  };
}

export type DecodedTokenIx = { kind: "approveChecked" | "transferChecked"; amountRaw: bigint; decimals: number } | { kind: "revoke" } | null;

export function decodeTokenIx(data: Uint8Array): DecodedTokenIx {
  if (data.length === 1 && data[0] === TOKEN_IX.revoke) return { kind: "revoke" };
  if (data.length === 10 && (data[0] === TOKEN_IX.approveChecked || data[0] === TOKEN_IX.transferChecked))
    return { kind: data[0] === TOKEN_IX.approveChecked ? "approveChecked" : "transferChecked", amountRaw: readU64le(data, 1), decimals: data[9] };
  return null;
}

// ---------- legacy transactions ----------

function compactU16(n: number): number[] {
  const out: number[] = [];
  let v = n;
  for (;;) {
    const b = v & 0x7f;
    v >>= 7;
    if (v) out.push(b | 0x80);
    else {
      out.push(b);
      return out;
    }
  }
}

function readCompactU16(b: Uint8Array, at: number): [number, number] {
  let n = 0;
  let shift = 0;
  let i = at;
  for (;;) {
    if (i >= b.length) throw new Error("truncated transaction");
    const x = b[i++];
    n |= (x & 0x7f) << shift;
    if (!(x & 0x80)) return [n, i];
    shift += 7;
    if (shift > 14) throw new Error("bad length");
  }
}

/** Compiles a legacy message. The fee payer comes first; then signers, then writable accounts. */
export function compileLegacyMessage(feePayer: string, ixs: Ix[], recentBlockhash: string): Uint8Array {
  const metas = new Map<string, { signer: boolean; writable: boolean }>();
  const add = (k: string, signer: boolean, writable: boolean) => {
    const m = metas.get(k) ?? { signer: false, writable: false };
    m.signer ||= signer;
    m.writable ||= writable;
    metas.set(k, m);
  };
  add(feePayer, true, true);
  for (const ix of ixs) {
    for (const k of ix.keys) add(k.pubkey, k.isSigner, k.isWritable);
    add(ix.programId, false, false);
  }
  const group = (m: { signer: boolean; writable: boolean }) => (m.signer ? (m.writable ? 0 : 1) : m.writable ? 2 : 3);
  const all = [...metas.entries()];
  const keys = [all[0], ...all.slice(1).sort((a, b) => group(a[1]) - group(b[1]))];
  const index = new Map(keys.map(([k], i) => [k, i]));
  const header = [
    keys.filter(([, m]) => m.signer).length,
    keys.filter(([, m]) => m.signer && !m.writable).length,
    keys.filter(([, m]) => !m.signer && !m.writable).length,
  ];
  const out: number[] = [...header, ...compactU16(keys.length)];
  for (const [k] of keys) {
    const bytes = b58decode(k);
    if (bytes.length !== 32) throw new Error("bad public key");
    out.push(...bytes);
  }
  const bh = b58decode(recentBlockhash);
  if (bh.length !== 32) throw new Error("bad blockhash");
  out.push(...bh, ...compactU16(ixs.length));
  for (const ix of ixs) {
    out.push(index.get(ix.programId)!, ...compactU16(ix.keys.length), ...ix.keys.map((k) => index.get(k.pubkey)!), ...compactU16(ix.data.length), ...ix.data);
  }
  return Uint8Array.from(out);
}

/** A transaction with empty signature slots, ready for wallets to sign. */
export function unsignedTransaction(message: Uint8Array): Uint8Array {
  const n = message[0];
  return Uint8Array.from([...compactU16(n), ...new Array(64 * n).fill(0), ...message]);
}

/** Puts a signature in the slot of the given signer. */
export function withSignature(tx: Uint8Array, signer: string, signature: Uint8Array): Uint8Array {
  const p = parseLegacyTransaction(tx);
  const slot = p.keys.slice(0, p.header[0]).indexOf(signer);
  if (slot < 0) throw new Error("not a signer of this transaction");
  const [, start] = readCompactU16(tx, 0);
  const out = Uint8Array.from(tx);
  out.set(signature, start + 64 * slot);
  return out;
}

export type ParsedTx = {
  signatures: Uint8Array[];
  message: Uint8Array;
  header: [number, number, number];
  keys: string[];
  writable: boolean[];
  blockhash: string;
  instructions: Array<{ programId: string; accounts: string[]; data: Uint8Array }>;
};

/** Parses a legacy transaction. Versioned transactions are refused. */
export function parseLegacyTransaction(bytes: Uint8Array): ParsedTx {
  let [nSig, i] = readCompactU16(bytes, 0);
  const signatures: Uint8Array[] = [];
  for (let k = 0; k < nSig; k++, i += 64) signatures.push(bytes.subarray(i, i + 64));
  const message = bytes.subarray(i);
  if (message.length < 3) throw new Error("truncated transaction");
  if (message[0] & 0x80) throw new Error("versioned transactions are not accepted here");
  const header: [number, number, number] = [message[0], message[1], message[2]];
  if (header[0] !== nSig) throw new Error("signature count does not match the message");
  let j = 3;
  let nKeys: number;
  [nKeys, j] = readCompactU16(message, j);
  const keys: string[] = [];
  for (let k = 0; k < nKeys; k++, j += 32) {
    if (j + 32 > message.length) throw new Error("truncated transaction");
    keys.push(b58encode(message.subarray(j, j + 32)));
  }
  if (j + 32 > message.length) throw new Error("truncated transaction");
  const blockhash = b58encode(message.subarray(j, j + 32));
  j += 32;
  let nIx: number;
  [nIx, j] = readCompactU16(message, j);
  const instructions: ParsedTx["instructions"] = [];
  for (let k = 0; k < nIx; k++) {
    const p = message[j++];
    let nAcc: number;
    [nAcc, j] = readCompactU16(message, j);
    const accounts = Array.from(message.subarray(j, j + nAcc)).map((x) => keys[x]);
    j += nAcc;
    let nData: number;
    [nData, j] = readCompactU16(message, j);
    const data = message.subarray(j, j + nData);
    j += nData;
    if (keys[p] === undefined || accounts.some((a) => a === undefined) || j > message.length) throw new Error("bad instruction");
    instructions.push({ programId: keys[p], accounts, data });
  }
  if (j !== message.length) throw new Error("trailing bytes in transaction");
  const writable = keys.map((_, k) => (k < header[0] ? k < header[0] - header[1] : k < nKeys - header[2]));
  return { signatures, message, header, keys, writable, blockhash, instructions };
}

const bytesEqual = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, k) => x === b[k]);

/**
 * Checks a signed transaction carries exactly the token instruction Steward built: same program,
 * same accounts, same amount and decimals, the run's wallet paying and signing. Compute budget
 * instructions a wallet adds for fees are allowed; anything else is refused. Returns the problem, or null.
 */
export function checkTokenTransaction(tx: ParsedTx, expected: Ix, feePayer: string): string | null {
  if (tx.keys[0] !== feePayer) return "the fee payer is not the run's wallet";
  const main = tx.instructions.filter((ix) => ix.programId !== COMPUTE_BUDGET_PROGRAM_ID);
  if (main.length !== 1) return `the transaction has ${main.length} instructions besides compute budget, and exactly one is allowed`;
  const ix = main[0];
  if (ix.programId !== expected.programId) return "the instruction is for a different token program";
  if (ix.accounts.length !== expected.keys.length || ix.accounts.some((a, k) => a !== expected.keys[k].pubkey)) return "the instruction accounts are not the expected ones";
  if (!bytesEqual(ix.data, expected.data)) return "the instruction amount or decimals are not the expected ones";
  const signers = new Set(tx.keys.slice(0, tx.header[0]));
  if (expected.keys.some((k) => k.isSigner && !signers.has(k.pubkey))) return "a required signer is missing";
  if (expected.keys.some((k) => k.isWritable && !tx.writable[tx.keys.indexOf(k.pubkey)])) return "an account that must be writable is read-only";
  return null;
}

// ---------- run state ----------

export type OnchainDelegation = { owner: string; mint: string; delegate: string | null; delegatedRaw: bigint; balanceRaw: bigint };

export type AllowanceState = {
  cluster: AllowanceCluster;
  mint: string;
  programId: string;
  tokenAccount: string;
  delegate: string;
  decimals: number;
  approvedRaw: string;
  remainingRaw: string;
  approvedAt: string;
  signature: string;
  used: Array<{ at: string; trancheIndex: number; amountRaw: string; remainingRaw: string }>;
  /** Grounded figures for the panel: allowance amount, its value, the cap, the remaining amount. */
  values: Sourced<unknown>[];
  revokeNeeded: { at: string; reason: string } | null;
  revoked: { at: string; signature: string | null } | null;
};

export type AllowanceStatus = "none" | "active" | "revoke_needed" | "revoked";

/** Why the executor must stop and the owner should revoke, or null while the run can still use the allowance. */
export function revokeNeededReason(s: RunState, now: string): string | null {
  const a = s.allowance;
  if (!a || a.revoked) return null;
  if (s.finished) return `the run finished (${s.finished.reason})`;
  if (s.killSwitch) return "the kill switch is on";
  if (s.plan && Date.parse(now) > Date.parse(s.plan.deadline)) return "the deadline passed";
  return null;
}

export function allowanceStatus(s: RunState, now: string): AllowanceStatus {
  const a = s.allowance;
  if (!a) return "none";
  if (a.revoked) return "revoked";
  return a.revokeNeeded || revokeNeededReason(s, now) ? "revoke_needed" : "active";
}

/** Whether the executor may act for this run now. Once the run stops it never acts again for that allowance. */
export function executorMayAct(s: RunState, now: string): { ok: true } | { ok: false; reason: string } {
  const a = s.allowance;
  if (!a) return { ok: false, reason: "no allowance was approved for this run" };
  if (a.revoked) return { ok: false, reason: "the allowance was revoked" };
  const why = a.revokeNeeded?.reason ?? revokeNeededReason(s, now);
  return why ? { ok: false, reason: `the executor stopped because ${why}` } : { ok: true };
}

/**
 * Checks one sale against the allowance: the token account must be the wallet's, for the run's mint,
 * with the executor still the delegate, and the sale must fit what is left both in the run's own
 * count and in the delegated amount on chain.
 */
export function checkDelegatedTranche(o: {
  trancheRaw: bigint;
  remainingRaw: bigint;
  onchain: OnchainDelegation | null;
  executor: string;
  wallet: string;
  mint: string;
  decimals: number;
}): { ok: true } | { ok: false; reason: string } {
  const fmt = (n: bigint) => fromRawAmount(n, o.decimals).toLocaleString("en-US", { maximumFractionDigits: o.decimals });
  if (o.trancheRaw <= 0n) return { ok: false, reason: "the sale has no size" };
  if (!o.onchain) return { ok: false, reason: "the token account could not be read on chain" };
  if (o.onchain.owner !== o.wallet) return { ok: false, reason: "the token account is not owned by the run's wallet" };
  if (o.onchain.mint !== o.mint) return { ok: false, reason: "the token account holds a different mint" };
  if (o.onchain.delegate !== o.executor) return { ok: false, reason: "the executor is no longer the delegate on chain" };
  if (o.trancheRaw > o.remainingRaw) return { ok: false, reason: `the sale of ${fmt(o.trancheRaw)} tokens is above the remaining allowance of ${fmt(o.remainingRaw)}` };
  if (o.trancheRaw > o.onchain.delegatedRaw) return { ok: false, reason: `the sale of ${fmt(o.trancheRaw)} tokens is above the delegated amount on chain, ${fmt(o.onchain.delegatedRaw)}` };
  if (o.trancheRaw > o.onchain.balanceRaw) return { ok: false, reason: "the wallet holds less than this sale" };
  return { ok: true };
}

/** Output may only go to a token account the run's wallet owns. */
export function checkProceedsOwner(destinationOwner: string | null | undefined, wallet: string): string | null {
  return destinationOwner === wallet ? null : "the route sends the output to an account the run's wallet does not own";
}

export function allowanceCapCheck(valueUsd: number, maxUsd: number): string | null {
  if (!Number.isFinite(valueUsd) || valueUsd <= 0) return "the allowance has no dollar value at the plan price";
  return valueUsd > maxUsd ? `the tokens left to sell are worth more than the STEWARD_ALLOWANCE_MAX_USD cap` : null;
}
