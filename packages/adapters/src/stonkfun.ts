import { makeSource, sourced, type Sourced } from "@steward/core";
import { TtlCache } from "./cache";
import { fetchJson, HttpError, RateLimiter } from "./http";

/**
 * What StonkFun knows about a token it launched. StonkFun is a Solana launchpad where each coin
 * is paired with a quote asset of the creator's choice (SOL, a tokenised stock, another coin).
 * Steward reads it only for a token's life stage and launch terms; prices, volume, holders and
 * impact still come from Coingecko and Jupiter.
 */
export type StonkLaunch = {
  mint: string;
  symbol: string;
  launchpad: string | null;
  /** "new" and "aboutToGraduate" are still on the bonding curve; "graduated" trades in a pool. */
  status: string;
  /** 0 to 100. */
  graduationProgress: number | null;
  createdAt: string | null;
  graduatedAt: string | null;
  quote: { mint: string; symbol: string; category: string | null } | null;
  feeModel: string | null;
  /** Token-2022 transfer tax in bps, as StonkFun reports it. */
  transferFeeBps: number | null;
  priceUsd: number | null;
  marketCapUsd: number | null;
  peakMarketCapUsd: number | null;
  volume24hUsd: number | null;
};

export type StonkPage<T> = { items: T[]; page: number; totalPages: number; total: number };

const n = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) ? x : typeof x === "string" && x !== "" && Number.isFinite(Number(x)) ? Number(x) : null);
const s = (x: unknown): string | null => (typeof x === "string" && x ? x : null);

/** Reads one token row. Field names follow the live `/api/public/v1/tokens` response. */
export function parseStonkToken(t: any): StonkLaunch | null {
  const mint = s(t?.mint);
  if (!mint) return null;
  return {
    mint,
    symbol: s(t.symbol) ?? mint.slice(0, 4),
    launchpad: s(t.launchpad),
    status: s(t.status) ?? "unknown",
    graduationProgress: n(t.graduationProgress),
    createdAt: s(t.createdAt),
    graduatedAt: s(t.graduatedAt),
    quote: t.quote && s(t.quote.mint) ? { mint: t.quote.mint, symbol: s(t.quote.symbol) ?? "?", category: s(t.quote.category) } : null,
    feeModel: s(t.feeModel),
    transferFeeBps: n(t.transferFee?.bps),
    priceUsd: n(t.market?.priceUsd),
    marketCapUsd: n(t.market?.marketCapUsd),
    peakMarketCapUsd: n(t.market?.peakMarketCapUsd),
    volume24hUsd: n(t.market?.volume24hUsd),
  };
}

export function isOnBondingCurve(l: Pick<StonkLaunch, "status">): boolean {
  return l.status === "new" || l.status === "aboutToGraduate";
}

/**
 * Read-only client for StonkFun's public API. No key. The documented limit is 60 requests a
 * minute per IP on `/api/public/v1`, so calls queue under 50 and responses are cached.
 */
export class StonkFunClient {
  readonly limiter = new RateLimiter(50, 60_000);
  readonly cache = new TtlCache();
  calls = 0;

  constructor(private readonly base = "https://www.stonkfun.xyz/api/public/v1") {}

  private async get<T>(path: string, params: Record<string, string | number | undefined>, ttlMs: number) {
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") clean[k] = String(v);
    const qs = new URLSearchParams(clean).toString();
    const url = `${this.base}${path}${qs ? `?${qs}` : ""}`;
    const { value, cachedAt } = await this.cache.getOrLoad(url, ttlMs, () => {
      this.calls++;
      return fetchJson<T>(url, { headers: { accept: "application/json" }, limiter: this.limiter });
    });
    return { json: value, source: makeSource("stonkfun", `/api/public/v1${path}`, clean, new Date(cachedAt).toISOString()) };
  }

  /** The launch record for a mint, or null when StonkFun did not launch it. */
  async token(mint: string): Promise<Sourced<StonkLaunch> | null> {
    let r;
    try {
      r = await this.get<any>(`/tokens/${mint}`, {}, 5 * 60_000);
    } catch (err) {
      if (err instanceof HttpError && (err.status === 404 || err.status === 400)) return null;
      throw err;
    }
    const d = r.json?.data;
    const parsed = parseStonkToken(d?.token ?? d);
    return parsed ? sourced(parsed, r.source, "data", { label: "StonkFun launch record" }) : null;
  }

  /** One page of tokens with a live pool, newest first unless `sort` says otherwise. */
  async tokens(opts: { status?: string; sort?: "marketCap" | "newest" | "volume"; page?: number; pageSize?: number } = {}): Promise<Sourced<StonkPage<StonkLaunch>>> {
    const r = await this.get<any>("/tokens", { status: opts.status, sort: opts.sort ?? "newest", page: opts.page ?? 1, pageSize: opts.pageSize ?? 100 }, 5 * 60_000);
    const d = r.json?.data ?? {};
    const items = ((d.tokens ?? []) as unknown[]).map(parseStonkToken).filter((x): x is StonkLaunch => !!x);
    const p = d.pagination ?? {};
    return sourced({ items, page: n(p.page) ?? 1, totalPages: n(p.totalPages) ?? 1, total: n(p.total) ?? items.length }, r.source, "data.tokens", { label: "StonkFun tokens" });
  }
}
