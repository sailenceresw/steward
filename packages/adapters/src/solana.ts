import { makeSource, sourced, type Sourced, type TransferFee } from "@steward/core";
import { TtlCache } from "./cache";
import { USDC_MINT } from "./env";
import { fetchJson, RateLimiter } from "./http";

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

export function base58(bytes: Uint8Array): string {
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

/**
 * The transaction id of a signed transaction: its first signature. Known before sending, so a
 * swap whose submission timed out can still be looked up on chain.
 */
export function signatureOfSignedTransaction(base64: string): string {
  const bytes = Uint8Array.from(Buffer.from(base64, "base64"));
  // bytes[0] is the signature count (a compact-u16; one byte for fewer than 128 signers).
  if (bytes.length < 65 || bytes[0] === 0 || bytes[0] > 127) throw new Error("Not a signed Solana transaction");
  const sig = bytes.subarray(1, 65);
  if (sig.every((b) => b === 0)) throw new Error("The transaction has not been signed");
  return base58(sig);
}

const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const TOKEN_2022 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

export type RpcHolding = { mint: string; decimals: number; balance: Sourced<number> };

export type ChainFill = {
  signature: string;
  slot: number;
  blockTime: number | null;
  ok: boolean;
  tokensSold: number;
  usdcReceived: number;
  values: Sourced<number>[];
};

/** Minimal JSON-RPC client. Reads balances and confirmed fills; it never signs anything. */
/** Number of signatures a serialized transaction needs. 1 means the wallet alone can sign and send it. */
export function requiredSigners(base64: string): number {
  const b = Uint8Array.from(Buffer.from(base64, "base64"));
  let i = 0;
  let count = 0;
  let shift = 0;
  for (;;) {
    const x = b[i++];
    count |= (x & 0x7f) << shift;
    if (!(x & 0x80)) break;
    shift += 7;
  }
  i += 64 * count;
  if (b[i] & 0x80) i++; // versioned message prefix
  if (i >= b.length) throw new Error("Not a Solana transaction");
  return b[i];
}

export class SolanaRpc {
  private readonly limiter = new RateLimiter(8, 1_000);
  private readonly cache = new TtlCache();
  private id = 0;

  constructor(readonly url: string) {}

  async call<T>(method: string, params: unknown[]): Promise<T> {
    const res = await fetchJson<{ result?: T; error?: { message: string } }>(this.url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++this.id, method, params }),
      limiter: this.limiter,
    });
    if (res.error) throw new Error(`RPC ${method}: ${res.error.message}`);
    return res.result as T;
  }

  /** The current epoch, which decides whether a scheduled transfer-fee change is in force. */
  async currentEpoch(): Promise<number> {
    const { value } = await this.cache.getOrLoad("epoch", 10 * 60_000, () => this.call<{ epoch: number }>("getEpochInfo", []));
    return value.epoch;
  }

  /**
   * The Token-2022 transfer fee in force for a mint, or null when the mint charges none
   * (classic SPL mints, and Token-2022 mints without the extension or with a zero fee).
   * A mint can schedule a new fee for a later epoch, so the newer one applies only from then.
   */
  async transferFee(mint: string): Promise<Sourced<TransferFee> | null> {
    const fetchedAt = new Date().toISOString();
    const { value: r } = await this.cache.getOrLoad(`mint:${mint}`, 60 * 60_000, () => this.call<any>("getAccountInfo", [mint, { encoding: "jsonParsed" }]));
    const info = r?.value?.data?.parsed?.info;
    const ext = (info?.extensions ?? []).find((e: any) => e?.extension === "transferFeeConfig");
    if (!ext?.state) return null;
    const { newerTransferFee: newer, olderTransferFee: older } = ext.state;
    const cfg = newer && (await this.currentEpoch()) >= Number(newer.epoch) ? newer : older;
    const bps = Number(cfg?.transferFeeBasisPoints ?? 0);
    if (!(bps > 0)) return null;
    const decimals = Number(info.decimals ?? 0);
    const maxRaw = Number(cfg.maximumFee);
    const fee: TransferFee = { bps, maxFeeTokens: Number.isFinite(maxRaw) ? maxRaw / 10 ** decimals : null };
    const source = makeSource("solana", "getAccountInfo", { mint }, fetchedAt);
    return sourced(fee, source, "extensions.transferFeeConfig", { label: "Transfer tax set on the token" });
  }

  /** Fallback when Coingecko wallet balances are thin: SPL balances straight from chain. */
  async tokenHoldings(owner: string): Promise<RpcHolding[]> {
    const fetchedAt = new Date().toISOString();
    const out = new Map<string, RpcHolding>();
    for (const programId of [TOKEN_PROGRAM, TOKEN_2022]) {
      const r = await this.call<any>("getParsedTokenAccountsByOwner", [owner, { programId }, { encoding: "jsonParsed" }]);
      const source = makeSource("solana", "getParsedTokenAccountsByOwner", { owner, programId }, fetchedAt);
      for (const acc of r?.value ?? []) {
        const info = acc.account?.data?.parsed?.info;
        const amt = Number(info?.tokenAmount?.uiAmountString ?? 0);
        if (!info || !(amt > 0)) continue;
        const prev = out.get(info.mint);
        const total = (prev?.balance.value ?? 0) + amt;
        out.set(info.mint, {
          mint: info.mint,
          decimals: info.tokenAmount.decimals,
          balance: sourced(total, source, `${info.mint}.uiAmount`, { unit: "tokens", label: "Balance from chain" }),
        });
      }
    }
    return [...out.values()];
  }

  /** Reads a confirmed swap and returns what the owner actually sold and received. */
  /** Successful transactions signed by owner since a moment, newest first. */
  async recentSignatures(owner: string, sinceMs: number, limit = 25): Promise<string[]> {
    const rows = await this.call<Array<{ signature: string; blockTime: number | null; err: unknown }>>("getSignaturesForAddress", [owner, { limit, commitment: "confirmed" }]);
    return rows.filter((r) => !r.err && r.blockTime !== null && r.blockTime * 1000 >= sinceMs).map((r) => r.signature);
  }

  async readFill(signature: string, owner: string, mint: string): Promise<ChainFill | null> {
    const tx = await this.call<any>("getTransaction", [
      signature,
      { encoding: "jsonParsed", maxSupportedTransactionVersion: 1, commitment: "confirmed" },
    ]);
    if (!tx) return null;
    const meta = tx.meta;
    const delta = (m: string) => {
      const sum = (list: any[]) =>
        (list ?? [])
          .filter((b) => b.owner === owner && b.mint === m)
          .reduce((a, b) => a + Number(b.uiTokenAmount?.uiAmountString ?? 0), 0);
      return sum(meta?.postTokenBalances) - sum(meta?.preTokenBalances);
    };
    const tokensSold = -delta(mint);
    const usdcReceived = delta(USDC_MINT);
    const source = makeSource("solana", "getTransaction", { signature }, new Date().toISOString());
    return {
      signature,
      slot: tx.slot,
      blockTime: tx.blockTime ?? null,
      ok: !meta?.err,
      tokensSold,
      usdcReceived,
      values: [
        sourced(tokensSold, source, "tokensSold", { unit: "tokens", label: "Tokens sold (from chain)" }),
        sourced(usdcReceived, source, "usdcReceived", { unit: "usd", label: "USDC received (from chain)" }),
      ],
    };
  }
}
