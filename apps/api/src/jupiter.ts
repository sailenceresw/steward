import type { Quote } from "@steward-pocket/desk";
import { USDC_MINT } from "./market";

export type JupiterQuote = { inTokens: number; outUsd: number; raw: unknown };

function num(x: unknown): number {
  const n = Number(x);
  return Number.isFinite(n) ? n : NaN;
}

/**
 * USDC out of a sell, from a Jupiter Swap API v2 /order body.
 * outAmount is in the output mint's base units. This app sells to USDC (6 decimals).
 */
export function quoteFromJupiter(body: any, inTokens: number): JupiterQuote | null {
  const out = num(body?.outAmount);
  if (!(out > 0) || !(inTokens > 0)) return null;
  return { inTokens, outUsd: out / 1_000_000, raw: body };
}

function orderUrl(base: string, params: Record<string, string>): string {
  const url = new URL(base);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return url.toString();
}

/** Slippage every Jupiter order asks for, in bps. Under core's SLIPPAGE_CEILING_BPS. */
export const SWAP_SLIPPAGE_BPS = 50;

export async function jupiterQuotes(opts: {
  quoteUrl: string;
  apiKey: string;
  mint: string;
  decimals: number;
  sizes: number[];
  fetch: (url: string, init: RequestInit) => Promise<{ status: number; body: unknown }>;
}): Promise<Quote[] | null> {
  const quotes: Quote[] = [];
  for (const tokens of opts.sizes) {
    if (!(tokens > 0)) continue;
    const amount = Math.round(tokens * 10 ** opts.decimals);
    if (!(amount > 0)) continue;
    const headers: Record<string, string> = { accept: "application/json" };
    if (opts.apiKey) headers["x-api-key"] = opts.apiKey;
    const res = await opts.fetch(
      orderUrl(opts.quoteUrl, {
        inputMint: opts.mint,
        outputMint: USDC_MINT,
        amount: String(amount),
        slippageBps: String(SWAP_SLIPPAGE_BPS),
      }),
      { headers },
    );
    if (res.status >= 400) return quotes.length ? quotes : null;
    const q = quoteFromJupiter(res.body, tokens);
    if (q) quotes.push({ inTokens: q.inTokens, outUsd: q.outUsd });
  }
  return quotes.length ? quotes : null;
}

/**
 * Unsigned Swap API v2 transaction for the connected wallet.
 * GET /swap/v2/order?taker= returns the transaction the phone signs.
 * The wallet sends it. This function does not call /execute and does not sign.
 */
export async function jupiterSwap(opts: {
  quoteUrl: string;
  swapUrl: string;
  apiKey: string;
  mint: string;
  decimals: number;
  tokens: number;
  user: string;
  fetch: (url: string, init: RequestInit) => Promise<{ status: number; body: unknown }>;
}): Promise<{ transaction: string; outUsd: number; requestId: string | null; router: string | null } | null> {
  const amount = Math.round(opts.tokens * 10 ** opts.decimals);
  if (!(amount > 0)) return null;
  // opts.swapUrl is the /execute endpoint. The phone signs and sends the order transaction itself.
  void opts.swapUrl;
  const headers: Record<string, string> = { accept: "application/json" };
  if (opts.apiKey) headers["x-api-key"] = opts.apiKey;
  const ordered = await opts.fetch(
    orderUrl(opts.quoteUrl, {
      inputMint: opts.mint,
      outputMint: USDC_MINT,
      amount: String(amount),
      taker: opts.user,
      slippageBps: String(SWAP_SLIPPAGE_BPS),
    }),
    { headers },
  );
  if (ordered.status >= 400) return null;
  const body = ordered.body as { transaction?: string; outAmount?: string; requestId?: string; router?: string; errorMessage?: string };
  const tx = body?.transaction;
  const q = quoteFromJupiter(body, opts.tokens);
  if (!q || typeof tx !== "string" || tx.length < 20) return null;
  return { transaction: tx, outUsd: q.outUsd, requestId: body.requestId ?? null, router: body.router ?? null };
}
