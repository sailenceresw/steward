import { USDC_MINT } from "./market";
import { WSOL_MINT } from "./tokens";

/** One shared trending list for every phone, so it costs a few CoinGecko calls an hour. */
export const TRENDING_TTL = 10 * 60_000;
export const TRENDING_PATH = "/onchain/networks/solana/trending_pools";

const USDT_MINT = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB";
/** Base tokens that are money, not the token a user is looking for. */
const QUOTE_MINTS = new Set([WSOL_MINT, USDC_MINT, USDT_MINT]);

export type TrendingRow = {
  mint: string;
  symbol: string;
  name: string;
  pool: string;
  dex: string;
  priceUsd: number;
  change1hPct: number | null;
  change24hPct: number | null;
  reserveUsd: number | null;
  volumeH24Usd: number | null;
};

const num = (x: unknown): number => (x === null || x === undefined || x === "" ? NaN : Number(x));
const orNull = (x: unknown): number | null => (Number.isFinite(num(x)) ? num(x) : null);

/**
 * Trending Solana pools as rows of the token each pool trades. The token is the pool's base;
 * a pool whose base is SOL, USDC or USDT is left out, and a token in several trending pools
 * appears once, at its highest place in CoinGecko's order.
 */
export function mapTrending(json: any): TrendingRow[] {
  const tokens = new Map<string, { symbol?: string; name?: string }>();
  for (const t of json?.included ?? []) {
    if (t?.type === "token" && typeof t.id === "string") tokens.set(t.id, t.attributes ?? {});
  }
  const rows: TrendingRow[] = [];
  const seen = new Set<string>();
  for (const p of json?.data ?? []) {
    const a = p?.attributes ?? {};
    const baseId: string = p?.relationships?.base_token?.data?.id ?? "";
    const mint = baseId.startsWith("solana_") ? baseId.slice("solana_".length) : "";
    if (!mint || QUOTE_MINTS.has(mint) || seen.has(mint)) continue;
    const price = num(a.base_token_price_usd);
    if (!(price > 0)) continue;
    const meta = tokens.get(baseId) ?? {};
    const fromName = String(a.name ?? "").split(" / ")[0]?.trim() ?? "";
    seen.add(mint);
    rows.push({
      mint,
      symbol: meta.symbol || fromName || "?",
      name: meta.name || meta.symbol || fromName || mint,
      pool: String(a.address ?? ""),
      dex: String(p?.relationships?.dex?.data?.id ?? ""),
      priceUsd: price,
      change1hPct: orNull(a.price_change_percentage?.h1),
      change24hPct: orNull(a.price_change_percentage?.h24),
      reserveUsd: orNull(a.reserve_in_usd),
      volumeH24Usd: orNull(a.volume_usd?.h24),
    });
  }
  return rows;
}

/** CoinGecko's ranked list for the Solana ecosystem, one shared copy cached like trending. */
export const TOP_TTL = 10 * 60_000;
export const TOP_PATH = "/coins/markets";
export const TOP_PARAMS = {
  vs_currency: "usd",
  category: "solana-ecosystem",
  order: "market_cap_desc",
  per_page: 100,
  page: 1,
  price_change_percentage: "1h,24h",
} as const;

/** The same ranked list, a page at a time, for the All tokens tab. */
export const ALL_PER_PAGE = 100;
export const ALL_MAX_PAGE = 100;

/** CoinGecko's on-chain search: a name, a symbol or a mint address, across every Solana pool it tracks. */
export const SEARCH_PATH = "/onchain/search/pools";
export const SEARCH_TTL = 2 * 60_000;

/**
 * Search results as tokens, the most traded first. Anyone can copy a name and claim a huge pool, and a copy
 * usually has no trades, so volume is the order and not liquidity.
 */
export function mapSearch(json: any): TrendingRow[] {
  return mapTrending(json).sort((a, b) => (b.volumeH24Usd ?? 0) - (a.volumeH24Usd ?? 0));
}

export type TopRow = TrendingRow & { rank: number | null; marketCapUsd: number | null };

/**
 * CoinGecko categories of coins that stand for something else: wrapped and bridged BTC, staked SOL,
 * LP shares, stablecoins, yield vaults, tokenized funds, gold and stocks. Their members are left
 * out of the top list. Membership barely moves, so each list is read once a day.
 */
export const TOP_SKIP_CATEGORIES = [
  "wrapped-tokens",
  "tokenized-btc",
  "asset-backed-tokens",
  "liquid-staking-tokens",
  "lp-tokens",
  "stablecoins",
  "yield-bearing-stablecoins",
  "yield-bearing-tokens",
  "tokenized-products",
] as const;
export const TOP_SKIP_TTL = 24 * 60 * 60_000;
export const topSkipParams = (category: string) => ({ vs_currency: "usd", category, order: "market_cap_desc", per_page: 250, page: 1 });

/** Coin ids from CoinGecko /coins/markets bodies. Anything that is not a list adds nothing. */
export function coinIds(bodies: unknown[]): Set<string> {
  const ids = new Set<string>();
  for (const b of bodies) if (Array.isArray(b)) for (const c of b) if (typeof c?.id === "string") ids.add(c.id);
  return ids;
}

/** A dollar stablecoin: priced within 3% of $1, or "usd" in the symbol. Not something to exit. */
export function isStablecoin(coin: { current_price?: unknown; symbol?: unknown }): boolean {
  const p = num(coin.current_price);
  return (p > 0.97 && p < 1.03) || /usd/i.test(String(coin.symbol ?? ""));
}

/**
 * Top Solana tokens by market cap. Each row needs a Solana mint from CoinGecko's platform list,
 * so every row can be opened and sold. SOL, USDC, USDT and other dollar stablecoins are left out,
 * and so is any coin id in `skip` (the TOP_SKIP_CATEGORIES members).
 */
export function mapTop(json: unknown, mintsById: Map<string, string>, skip: Set<string> = new Set()): TopRow[] {
  if (!Array.isArray(json)) return [];
  const rows: TopRow[] = [];
  const seen = new Set<string>();
  for (const c of json as any[]) {
    const id = String(c?.id ?? "");
    const mint = mintsById.get(id);
    const price = num(c?.current_price);
    if (!mint || QUOTE_MINTS.has(mint) || seen.has(mint) || skip.has(id) || !(price > 0) || isStablecoin(c)) continue;
    seen.add(mint);
    rows.push({
      mint,
      symbol: String(c.symbol ?? "?").toUpperCase(),
      name: String(c.name ?? c.symbol ?? mint),
      pool: "",
      dex: "",
      priceUsd: price,
      change1hPct: orNull(c.price_change_percentage_1h_in_currency),
      change24hPct: orNull(c.price_change_percentage_24h_in_currency ?? c.price_change_percentage_24h),
      reserveUsd: null,
      volumeH24Usd: orNull(c.total_volume),
      rank: orNull(c.market_cap_rank),
      // CoinGecko sends 0 when it does not know the market cap.
      marketCapUsd: orNull(c.market_cap) || null,
    });
  }
  return rows;
}
