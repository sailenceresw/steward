import type { Quote } from "./types";

/**
 * A Token-2022 transfer fee ("transfer tax"). The token program withholds `bps` of every
 * transfer, capped at `maxFeeTokens` per transfer when the mint sets a cap. Selling moves the
 * tokens from the seller to the pool, so every sale pays it once.
 */
export type TransferFee = { bps: number; maxFeeTokens: number | null };

/** Tokens withheld from one transfer of `tokens`. */
export function transferFeeTokens(tokens: number, fee: TransferFee): number {
  if (!(tokens > 0) || !(fee.bps > 0)) return 0;
  const raw = (tokens * fee.bps) / 10_000;
  return fee.maxFeeTokens !== null && fee.maxFeeTokens >= 0 ? Math.min(raw, fee.maxFeeTokens) : raw;
}

/**
 * Whether a quote's price already shows the tax. Compares the price the smallest quote pays per
 * token with the pool's reference price: a gap of at least `share` of the tax means the router
 * priced the tax in. Small quotes carry almost no impact, so the rest of the gap is DEX fees.
 *
 * With a 1% tax and a pool fee near 1% this can read a fee as the tax. That errs towards not
 * subtracting the tax a second time, and the report says which way it went.
 */
export function quoteShowsTax(quotes: Quote[], refPriceUsd: number, fee: TransferFee, share = 0.8): boolean | null {
  if (!(refPriceUsd > 0) || !(fee.bps > 0)) return null;
  const small = [...quotes].filter((q) => q.inTokens > 0 && q.outUsd > 0).sort((a, b) => a.inTokens - b.inTokens)[0];
  if (!small) return null;
  const gap = 1 - small.outUsd / small.inTokens / refPriceUsd;
  return gap >= (share * fee.bps) / 10_000;
}

export type TaxedExit = {
  /** USD the tax takes from selling the whole position in one swap. */
  taxUsd: number;
  /** Realisable value with the tax taken out exactly once. */
  realisableUsd: number | null;
  /** How the tax was handled, for the report and the provenance trail. */
  method: "already_in_quote" | "subtracted" | "no_tax";
};

/**
 * Realisable value after the transfer tax. If the full-size quote already shows the tax it is
 * left alone; otherwise the tax on the whole position, at the quote's own price, is subtracted.
 */
export function applyTransferFee(
  realisableUsd: number | null,
  positionTokens: number,
  fee: TransferFee | null,
  shownInQuote: boolean | null,
): TaxedExit {
  if (!fee || !(fee.bps > 0)) return { taxUsd: 0, realisableUsd, method: "no_tax" };
  const feeTokens = transferFeeTokens(positionTokens, fee);
  const pricePerToken = realisableUsd !== null && positionTokens > 0 ? realisableUsd / positionTokens : 0;
  // The quote already sold net of the tax: its tax is what the withheld tokens would have fetched.
  const taxUsd = feeTokens * pricePerToken;
  if (realisableUsd === null) return { taxUsd: 0, realisableUsd: null, method: shownInQuote ? "already_in_quote" : "subtracted" };
  if (shownInQuote) return { taxUsd, realisableUsd, method: "already_in_quote" };
  return { taxUsd, realisableUsd: Math.max(0, realisableUsd - taxUsd), method: "subtracted" };
}

/** Share of one sale the transfer tax takes, in bps: the rate, or less when the cap binds. */
export function effectiveTaxBps(tokens: number, fee: TransferFee | null | undefined): number {
  if (!fee || !(tokens > 0)) return 0;
  return (transferFeeTokens(tokens, fee) / tokens) * 10_000;
}

/**
 * Multiplier for proceeds estimated from Jupiter quotes. When the quotes already price the tax
 * in, they need no change; otherwise each sale loses its effective tax.
 */
export function quoteNetFactor(tokens: number, tax: (TransferFee & { inQuote: boolean }) | null | undefined): number {
  if (!tax || tax.inQuote) return 1;
  return 1 - effectiveTaxBps(tokens, tax) / 10_000;
}
