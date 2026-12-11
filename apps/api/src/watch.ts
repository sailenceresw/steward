import { ImpactCurve, paperQuotes, riskScore, type Quote, type TokenSecurity } from "@steward-pocket/desk";
import { CoinGecko, mapLiquidity, mapPools, mapTokenMeta } from "./coingecko";
import { assembleRow, fixtureCatalog, netLpRemovedPct, securityOf } from "./market";

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export type WatchRow = {
  mint: string;
  symbol: string;
  name: string;
  priced: boolean;
  priceUsd: number | null;
  change1hPct: number | null;
  change24hPct: number | null;
  reserveUsd: number | null;
  volumeH1Usd: number | null;
  volumeH24Usd: number | null;
  /** Net pool depth removed in the last hour of liquidity events. Null when that sample is missing. */
  lpRemovedPct: number | null;
  haircutBps: number | null;
  risk: number | null;
  riskLabel: "calm" | "watch" | "hot" | null;
  /** Mint authority, freeze authority and honeypot flag from CoinGecko token info. Missing when it was not read. */
  security?: TokenSecurity;
  reason?: string;
  source: "coingecko" | "fixture";
};

const WATCH_TTL = 15 * 60_000;

function fromParts(mint: string, source: WatchRow["source"]): WatchRow {
  const parts = fixtureCatalog().find((item) => item.mint === mint);
  if (!parts) {
    return {
      mint,
      symbol: "?",
      name: mint,
      priced: false,
      priceUsd: null,
      change1hPct: null,
      change24hPct: null,
      reserveUsd: null,
      volumeH1Usd: null,
      volumeH24Usd: null,
      lpRemovedPct: null,
      haircutBps: null,
      risk: null,
      riskLabel: null,
      reason: "No sample row for this mint. Set COINGECKO_API_KEY for a live quote.",
      source,
    };
  }
  const row = assembleRow(parts);
  const risk = riskScore({
    haircutBps: row.haircutBps,
    reserveUsd: row.reserveUsd,
    lpRemovedPct: row.lpRemovedPct,
    holderFlagged: row.holder?.flagged ?? false,
  });
  return {
    mint,
    symbol: row.symbol,
    name: row.name,
    priced: true,
    priceUsd: row.priceUsd,
    change1hPct: row.priceChange1hPct ?? null,
    change24hPct: row.priceChange24hPct ?? null,
    reserveUsd: row.reserveUsd,
    volumeH1Usd: row.volumeH1Usd,
    volumeH24Usd: row.volumeH24Usd,
    lpRemovedPct: row.lpRemovedPct,
    haircutBps: row.haircutBps,
    risk: risk.score,
    riskLabel: risk.label,
    security: securityOf(parts.meta),
    source: "fixture",
  };
}

function haircutOfHundred(price: number, reserve: number): number | null {
  if (!(price > 0) || !(reserve > 0)) return null;
  const tokens = 100 / price;
  const quotes: Quote[] = paperQuotes(tokens, price, reserve);
  if (!quotes.length) return null;
  try {
    const curve = new ImpactCurve(quotes, "paper-reserve");
    const out = curve.proceedsUsd(tokens);
    return Math.round(10_000 * (1 - out / 100));
  } catch {
    return null;
  }
}

export async function watchRows(cg: CoinGecko, mints: string[]): Promise<WatchRow[]> {
  const unique = [...new Set(mints.map((mint) => mint.trim()).filter(Boolean))].slice(0, 12);
  if (!cg.configured) return unique.map((mint) => fromParts(mint, "fixture"));
  const rows: WatchRow[] = [];
  for (const mint of unique) {
    try {
      const [infoBody, poolsBody] = await Promise.all([
        cg.get(`/onchain/networks/solana/tokens/${mint}/info`, {}, 60 * 60_000).catch(() => null),
        cg.get(`/onchain/networks/solana/tokens/${mint}/pools`, { page: 1 }, WATCH_TTL).catch(() => null),
      ]);
      const meta = infoBody ? mapTokenMeta(infoBody, mint) : { symbol: "?", name: mint, decimals: 0, mintAuthority: null, freezeAuthority: null, honeypot: null };
      const pool = poolsBody ? (mapPools(poolsBody, mint)[0] ?? null) : null;
      let price = pool?.priceUsd ?? 0;
      let change = pool?.change24hPct ?? null;
      const change1h = pool?.change1hPct ?? null;
      if (!(price > 0)) {
        const priceBody = await cg.get(`/onchain/simple/networks/solana/token_price/${mint}`, {}, WATCH_TTL).catch(() => null);
        const simple = Number((priceBody as { data?: { attributes?: { token_prices?: Record<string, string> } } } | null)?.data?.attributes?.token_prices?.[mint]);
        if (simple > 0) price = simple;
      }
      if (!(price > 0)) {
        rows.push({
          mint,
          symbol: meta.symbol,
          name: meta.name,
          priced: false,
          priceUsd: null,
          change1hPct: null,
          change24hPct: null,
          reserveUsd: null,
          volumeH1Usd: null,
          volumeH24Usd: null,
          lpRemovedPct: null,
          haircutBps: null,
          risk: null,
          riskLabel: null,
          reason: "No listed price and no on-chain pool. Nothing here is a price.",
          ...(infoBody ? { security: securityOf(meta) } : {}),
          source: "coingecko",
        });
        continue;
      }
      const reserve = pool && pool.reserveUsd > 0 ? pool.reserveUsd : null;
      const poolId = pool?.address && BASE58.test(pool.address) ? pool.address : "";
      let lpRemovedPct: number | null = null;
      if (poolId) {
        const liqBody = await cg.get(`/onchain/networks/solana/pools/${poolId}/liquidity_events`, { per_page: 50 }, WATCH_TTL).catch(() => null);
        if (liqBody) lpRemovedPct = netLpRemovedPct(mapLiquidity(liqBody, Math.floor(Date.now() / 1000) - 3600), reserve);
      }
      const haircut = reserve ? haircutOfHundred(price, reserve) : null;
      const risk = riskScore({ haircutBps: haircut, reserveUsd: reserve, lpRemovedPct, holderFlagged: false });
      rows.push({
        mint,
        symbol: meta.symbol,
        name: meta.name,
        priced: true,
        priceUsd: price,
        change1hPct: change1h,
        change24hPct: change,
        reserveUsd: reserve,
        volumeH1Usd: pool?.volumeH1Usd ?? null,
        volumeH24Usd: pool?.volumeH24Usd ?? null,
        lpRemovedPct,
        haircutBps: haircut,
        risk: risk.score,
        riskLabel: risk.label,
        ...(infoBody ? { security: securityOf(meta) } : {}),
        source: "coingecko",
      });
    } catch (err) {
      rows.push({
        mint,
        symbol: "?",
        name: mint,
        priced: false,
        priceUsd: null,
        change1hPct: null,
        change24hPct: null,
        reserveUsd: null,
        volumeH1Usd: null,
        volumeH24Usd: null,
        lpRemovedPct: null,
        haircutBps: null,
        risk: null,
        riskLabel: null,
        reason: err instanceof Error ? err.message : "Could not load this mint",
        source: "coingecko",
      });
    }
  }
  return rows;
}
