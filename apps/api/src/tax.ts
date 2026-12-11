// Token-2022 transfer tax for the phone server. The reading follows packages/adapters/src/solana.ts,
// which the website uses; apps/api does not depend on @steward/adapters, so the few lines live here.
import { haircutBps } from "@steward-pocket/desk";
import { applyTransferFee, quoteShowsTax, type Quote, type TransferFee } from "@steward/core";
import type { FetchLike } from "./coingecko";

/** A mint's fee setting barely moves. A scheduled change waits for its epoch, which the epoch read covers. */
export const FEE_TTL_MS = 60 * 60_000;
/** A failed read is tried again after this long, not on every request. */
export const FEE_RETRY_MS = 5 * 60_000;
const EPOCH_TTL_MS = 10 * 60_000;

/** `known: false` means the RPC read failed: the tax is unknown, not zero. */
export type FeeRead = { fee: TransferFee | null; known: boolean };

/**
 * The transfer fee in force for a mint, from a jsonParsed `getAccountInfo`. Null when the mint charges
 * none: classic SPL mints, and Token-2022 mints without the extension or with a zero fee. A mint can
 * schedule a newer fee for a later epoch, so the newer one applies only from that epoch.
 */
export function parseTransferFee(account: unknown, epoch: number | null): TransferFee | null {
  const info = (account as any)?.value?.data?.parsed?.info;
  const ext = (info?.extensions ?? []).find((e: any) => e?.extension === "transferFeeConfig");
  if (!ext?.state) return null;
  const { newerTransferFee: newer, olderTransferFee: older } = ext.state;
  const cfg = newer && epoch !== null && epoch >= Number(newer.epoch) ? newer : older;
  const bps = Number(cfg?.transferFeeBasisPoints ?? 0);
  if (!(bps > 0)) return null;
  const decimals = Number(info.decimals ?? 0);
  const maxRaw = Number(cfg.maximumFee);
  return { bps, maxFeeTokens: Number.isFinite(maxRaw) ? maxRaw / 10 ** decimals : null };
}

/** Reads and caches transfer fees per mint from one Solana RPC endpoint. */
export class TransferFees {
  private readonly cache = new Map<string, { at: number; read: FeeRead }>();
  private epoch: { at: number; value: number } | null = null;

  constructor(
    private readonly fetch: FetchLike,
    private readonly rpcUrl: string,
    private readonly now: () => number = Date.now,
  ) {}

  private async call(method: string, params: unknown[]): Promise<any> {
    const res = await this.fetch(this.rpcUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    const body = res.body as any;
    if (res.status >= 400 || !body || body.error || !("result" in body)) throw new Error(`RPC ${method} failed`);
    return body.result;
  }

  private async currentEpoch(): Promise<number | null> {
    if (this.epoch && this.now() - this.epoch.at < EPOCH_TTL_MS) return this.epoch.value;
    try {
      const value = Number((await this.call("getEpochInfo", []))?.epoch);
      if (!Number.isFinite(value)) return null;
      this.epoch = { at: this.now(), value };
      return value;
    } catch {
      return null;
    }
  }

  /** When the chain was last read for this mint's transfer fee. Null when it was not. */
  fetchedAt(mint: string): string | null {
    const hit = this.cache.get(mint);
    return hit ? new Date(hit.at).toISOString() : null;
  }

  async read(mint: string): Promise<FeeRead> {
    const hit = this.cache.get(mint);
    if (hit && this.now() - hit.at < (hit.read.known ? FEE_TTL_MS : FEE_RETRY_MS)) return hit.read;
    let read: FeeRead;
    try {
      const account = await this.call("getAccountInfo", [mint, { encoding: "jsonParsed" }]);
      const scheduled = (account?.value?.data?.parsed?.info?.extensions ?? []).some((e: any) => e?.extension === "transferFeeConfig" && e?.state?.newerTransferFee);
      read = { fee: parseTransferFee(account, scheduled ? await this.currentEpoch() : null), known: true };
    } catch {
      read = { fee: null, known: false };
    }
    this.cache.set(mint, { at: this.now(), read });
    return read;
  }
}

/** The tax as a run and a row carry it: the mint's rate and cap, and whether Jupiter's quotes already price it in. */
export type TaxOnSale = TransferFee & { inQuote: boolean };

/**
 * Decides whether the quotes behind a row already include the tax. Paper quotes come from pool
 * reserves and never do. Jupiter's are checked against the pool price with core's `quoteShowsTax`.
 */
export function taxOnSale(fee: TransferFee | null, quotes: Array<Pick<Quote, "inTokens" | "outUsd">>, fromJupiter: boolean, refPriceUsd: number): TaxOnSale | null {
  if (!fee || !(fee.bps > 0)) return null;
  // quoteShowsTax reads only inTokens and outUsd, which the phone's quotes carry.
  return { ...fee, inQuote: fromJupiter ? quoteShowsTax(quotes as Quote[], refPriceUsd, fee) === true : false };
}

/** Fields a row gains from the tax. Absent fields mean the server did not read the mint, as before this change. */
export type RowTax = { transferTaxBps: number | null; transferTaxUsd: number | null };

/**
 * Takes the tax out of a row's real sell value exactly once, with core's `applyTransferFee`, and
 * moves the haircut to match. `transferTaxBps` is the mint's rate; null when the read failed.
 */
export function taxRow<R extends { balanceTokens: number; quotedUsd: number; realisableUsd: number | null; haircutBps: number | null }>(
  row: R,
  read: FeeRead | undefined,
  tax: TaxOnSale | null,
): R & Partial<RowTax> {
  if (!read) return row;
  if (!read.known) return { ...row, transferTaxBps: null, transferTaxUsd: null };
  if (!tax) return { ...row, transferTaxBps: 0, transferTaxUsd: 0 };
  const taxed = applyTransferFee(row.realisableUsd, row.balanceTokens, tax, tax.inQuote);
  const realisableUsd = taxed.realisableUsd;
  return { ...row, realisableUsd, haircutBps: haircutBps(row.quotedUsd, realisableUsd), transferTaxBps: tax.bps, transferTaxUsd: taxed.taxUsd };
}
