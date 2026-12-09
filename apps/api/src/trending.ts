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
