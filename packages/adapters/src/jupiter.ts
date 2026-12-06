import { makeSource, sourced, type Quote, type Sourced } from "@steward/core";
import { TtlCache } from "./cache";
import { USDC_MINT } from "./env";
import { fetchJson, HttpError, RateLimiter } from "./http";

export type OrderResponse = {
  inAmount: string;
  outAmount: string;
  priceImpact?: number;
  priceImpactPct?: string;
  router?: string;
  swapType?: string;
  feeBps?: number;
  /** Jupiter's slippage for this order: its automatic estimate, or the value passed in. */
  slippageBps?: number;
  /** Minimum output after slippage, in the output token's smallest unit. */
  otherAmountThreshold?: string;
  transaction: string | null;
  requestId: string;
  errorCode?: number;
  errorMessage?: string;
  error?: string;
};

export type ExecuteResponse = {
  status: "Success" | "Failed";
  signature?: string;
  slot?: string;
  error?: string;
  code?: number;
  totalInputAmount?: string;
  totalOutputAmount?: string;
  inputAmountResult?: string;
  outputAmountResult?: string;
};

/** Jupiter Swap API V2. Quotes for impact, orders and managed execution for live tranches. */
export class JupiterClient {
  readonly limiter: RateLimiter;
  private readonly cache = new TtlCache();
  private readonly base = "https://api.jup.ag/swap/v2";

  constructor(private readonly apiKey: string | null) {
    // Keyless access is 0.5 requests per second over a 60 second window.
    this.limiter = apiKey ? new RateLimiter(55, 60_000) : new RateLimiter(18, 60_000);
  }

  private headers(): Record<string, string> {
    return this.apiKey ? { "x-api-key": this.apiKey, accept: "application/json" } : { accept: "application/json" };
  }

  async order(params: { inputMint: string; outputMint: string; amount: string; taker?: string; slippageBps?: number }): Promise<{ order: OrderResponse; fetchedAt: string }> {
    const qs = new URLSearchParams({ inputMint: params.inputMint, outputMint: params.outputMint, amount: params.amount });
    if (params.taker) qs.set("taker", params.taker);
    if (params.slippageBps !== undefined) qs.set("slippageBps", String(params.slippageBps));
    const url = `${this.base}/order?${qs}`;
    const run = () => fetchJson<OrderResponse>(url, { headers: this.headers(), limiter: this.limiter });
    if (params.taker) return { order: await run(), fetchedAt: new Date().toISOString() };
    const { value, cachedAt } = await this.cache.getOrLoad(url, 20_000, run);
    return { order: value, fetchedAt: new Date(cachedAt).toISOString() };
  }

  /** Quote for selling `tokens` of a mint into USDC. Null when Jupiter has no route. */
  async quoteSell(mint: string, tokens: number, decimals: number, label?: string): Promise<Sourced<Quote> | null> {
    const raw = BigInt(Math.floor(tokens * 10 ** decimals));
    if (raw <= 0n) return null;
    const amount = raw.toString();
    let res: { order: OrderResponse; fetchedAt: string };
    try {
      res = await this.order({ inputMint: mint, outputMint: USDC_MINT, amount });
    } catch (err) {
      // A 4xx means Jupiter has no route for this size. Rate limits and outages are real errors.
      if (err instanceof HttpError && err.status >= 400 && err.status < 500 && err.status !== 429) return null;
      throw err;
    }
    const o = res.order;
    if (!o || !o.outAmount || o.outAmount === "0") return null;
    const source = makeSource("jupiter", "/swap/v2/order", { inputMint: mint, outputMint: USDC_MINT, amount }, res.fetchedAt);
    const q: Quote = {
      inputMint: mint,
      outputMint: USDC_MINT,
      inTokens: Number(o.inAmount) / 10 ** decimals,
      outUsd: Number(o.outAmount) / 1e6,
      jupiterImpactPct: typeof o.priceImpact === "number" ? o.priceImpact : o.priceImpactPct ? Number(o.priceImpactPct) * 100 : null,
      router: o.router ?? o.swapType ?? "unknown",
      feeBps: o.feeBps ?? 0,
      slippageBps: typeof o.slippageBps === "number" ? o.slippageBps : null,
    };
    return sourced(q, source, "outAmount", { unit: "usd", label: label ?? "Jupiter quote" });
  }

  async execute(signedTransaction: string, requestId: string): Promise<ExecuteResponse> {
    return fetchJson<ExecuteResponse>(`${this.base}/execute`, {
      method: "POST",
      headers: { ...this.headers(), "content-type": "application/json" },
      body: JSON.stringify({ signedTransaction, requestId }),
      limiter: this.limiter,
      retries: 0,
      timeoutMs: 60_000,
    });
  }
}
