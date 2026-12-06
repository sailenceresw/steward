import { createPrivateKey, createPublicKey, sign as edSign, verify as edVerify, type KeyObject } from "node:crypto";
import { b58decode, b58encode, makeSource, sourced, tokenProgramFor, type AllowanceCluster, type AllowanceFlags, type OnchainDelegation, type Sourced } from "@steward/core";
import { SolanaRpc } from "./solana";

/**
 * The executor for the allowance preview. Its secret key comes from STEWARD_EXECUTOR_KEY on the
 * server. The key stays inside this closure: the object carries only the public key, serializes to
 * the public key alone, and no error message quotes the key.
 */
export type Executor = { readonly publicKey: string; sign(message: Uint8Array): Uint8Array };

const PKCS8_ED25519 = Buffer.from("302e020100300506032b657004220420", "hex");
const SPKI_ED25519 = Buffer.from("302a300506032b6570032100", "hex");
const BAD_KEY = "STEWARD_EXECUTOR_KEY is not a valid Solana secret key (a 64-byte keypair as a JSON array or base58)";

export function executorFromSecret(raw: string | null | undefined): Executor | null {
  const text = raw?.trim();
  if (!text) return null;
  let bytes: Uint8Array;
  try {
    bytes = text.startsWith("[") ? Uint8Array.from(JSON.parse(text) as number[]) : b58decode(text);
  } catch {
    throw new Error(BAD_KEY);
  }
  if (bytes.length !== 64 && bytes.length !== 32) throw new Error(BAD_KEY);
  let key: KeyObject;
  try {
    key = createPrivateKey({ key: Buffer.concat([PKCS8_ED25519, Buffer.from(bytes.subarray(0, 32))]), format: "der", type: "pkcs8" });
  } catch {
    throw new Error(BAD_KEY);
  }
  const pub = createPublicKey(key).export({ format: "der", type: "spki" }).subarray(-32);
  const matches = bytes.length === 32 || Buffer.from(bytes.subarray(32)).equals(pub);
  bytes.fill(0);
  if (!matches) throw new Error("STEWARD_EXECUTOR_KEY does not match its own public key");
  const publicKey = b58encode(pub);
  return Object.freeze({
    publicKey,
    sign: (message: Uint8Array) => new Uint8Array(edSign(null, Buffer.from(message), key)),
    toJSON: () => ({ publicKey }),
  });
}

/** Checks an ed25519 signature by a Solana public key. */
export function verifySolanaSignature(publicKey: string, message: Uint8Array, signature: Uint8Array): boolean {
  try {
    const pub = createPublicKey({ key: Buffer.concat([SPKI_ED25519, Buffer.from(b58decode(publicKey))]), format: "der", type: "spki" });
    return edVerify(null, Buffer.from(message), pub, Buffer.from(signature));
  } catch {
    return false;
  }
}

export const DEVNET_RPC_URL = "https://api.devnet.solana.com";

export type TokenAccountRead = { onchain: OnchainDelegation; programId: string; delegated: Sourced<number> };

/** Reads and sends on the allowance cluster. Built for every server; the flags decide what may start. */
export class AllowanceGateway {
  private readonly rpcs = new Map<AllowanceCluster, SolanaRpc>();

  constructor(
    readonly flags: AllowanceFlags,
    private readonly urls: { devnet: string; mainnet: string },
    private readonly secret: () => string | null,
  ) {}

  /** The executor, or null when STEWARD_EXECUTOR_KEY is not set. Read when needed, never stored on the gateway. */
  executor(): Executor | null {
    return executorFromSecret(this.secret());
  }

  rpc(cluster: AllowanceCluster): SolanaRpc {
    let r = this.rpcs.get(cluster);
    if (!r) {
      r = new SolanaRpc(cluster === "devnet" ? this.urls.devnet : this.urls.mainnet);
      this.rpcs.set(cluster, r);
    }
    return r;
  }

  async mintInfo(cluster: AllowanceCluster, mint: string): Promise<{ programId: string | null; decimals: number } | null> {
    const r = await this.rpc(cluster).call<any>("getAccountInfo", [mint, { encoding: "jsonParsed", commitment: "confirmed" }]);
    const v = r?.value;
    if (!v) return null;
    const info = v.data?.parsed?.info;
    if (v.data?.parsed?.type !== "mint" || typeof info?.decimals !== "number") return null;
    return { programId: tokenProgramFor(v.owner), decimals: info.decimals };
  }

  /** The wallet's token account for a mint with the largest balance, or null. */
  async tokenAccountFor(cluster: AllowanceCluster, owner: string, mint: string): Promise<string | null> {
    const r = await this.rpc(cluster).call<any>("getTokenAccountsByOwner", [owner, { mint }, { encoding: "jsonParsed", commitment: "confirmed" }]);
    const best = (r?.value ?? [])
      .map((a: any) => ({ pubkey: a.pubkey as string, raw: BigInt(a.account?.data?.parsed?.info?.tokenAmount?.amount ?? "0") }))
      .sort((a: { raw: bigint }, b: { raw: bigint }) => (b.raw > a.raw ? 1 : b.raw < a.raw ? -1 : 0))[0];
    return best?.pubkey ?? null;
  }

  /** The token account as the chain sees it now: owner, mint, delegate, delegated amount, balance. */
  async tokenAccount(cluster: AllowanceCluster, account: string): Promise<TokenAccountRead | null> {
    const at = new Date().toISOString();
    const r = await this.rpc(cluster).call<any>("getAccountInfo", [account, { encoding: "jsonParsed", commitment: "confirmed" }]);
    const v = r?.value;
    const info = v?.data?.parsed?.info;
    const programId = tokenProgramFor(v?.owner);
    if (!info || !programId || v.data.parsed.type !== "account") return null;
    const decimals = Number(info.tokenAmount?.decimals ?? 0);
    const delegatedRaw = BigInt(info.delegatedAmount?.amount ?? "0");
    const onchain: OnchainDelegation = {
      owner: info.owner,
      mint: info.mint,
      delegate: info.delegate ?? null,
      delegatedRaw: info.delegate ? delegatedRaw : 0n,
      balanceRaw: BigInt(info.tokenAmount?.amount ?? "0"),
    };
    const source = makeSource("solana", "getAccountInfo", { account, cluster }, at);
    const delegated = sourced(Number(onchain.delegatedRaw) / 10 ** decimals, source, "delegatedAmount", { unit: "tokens", label: "Delegated amount on chain" });
    return { onchain, programId, delegated };
  }

  async latestBlockhash(cluster: AllowanceCluster): Promise<string> {
    const r = await this.rpc(cluster).call<{ value: { blockhash: string } }>("getLatestBlockhash", [{ commitment: "confirmed" }]);
    return r.value.blockhash;
  }

  async send(cluster: AllowanceCluster, base64: string): Promise<string> {
    return this.rpc(cluster).call<string>("sendTransaction", [base64, { encoding: "base64", preflightCommitment: "confirmed" }]);
  }

  /** Waits for a signature to confirm. False when it failed or did not show in time. */
  async confirm(cluster: AllowanceCluster, signature: string, tries = 20, waitMs = 1500): Promise<boolean> {
    for (let i = 0; i < tries; i++) {
      const r = await this.rpc(cluster).call<any>("getSignatureStatuses", [[signature]]).catch(() => null);
      const st = r?.value?.[0];
      if (st?.err) return false;
      if (st?.confirmationStatus === "confirmed" || st?.confirmationStatus === "finalized") return true;
      if (i < tries - 1) await new Promise((res) => setTimeout(res, waitMs));
    }
    return false;
  }

  /** Simulates without sending. Signatures are not checked, so the user's slot can stay empty. */
  async simulate(cluster: AllowanceCluster, base64: string): Promise<{ err: unknown; logs: string[] }> {
    const r = await this.rpc(cluster).call<any>("simulateTransaction", [base64, { encoding: "base64", sigVerify: false, commitment: "confirmed" }]);
    return { err: r?.value?.err ?? null, logs: r?.value?.logs ?? [] };
  }
}
