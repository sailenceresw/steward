import {
  buildExitRow,
  holderRace,
  paperQuotes,
  rankLadder,
  volumeProfile,
  type Candle,
  type ExitRow,
  type Holder,
  type HolderRace,
  type ImpactSource,
  type Quote,
  type RowSources,
  type TokenSecurity,
} from "@steward-pocket/desk";
import { launchCooldown, LP_PULL_LIMIT_PCT } from "@steward/core";
import type { PoolTrades } from "./checks";
import type { LaunchStage, LiquiditySums, PoolSnap, TokenMeta } from "./coingecko";
import { taxOnSale, taxRow, type FeeRead, type TaxOnSale } from "./tax";

export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

/** Illustrative long-tail book used in judge mode. Positions are paper, prices are live when a key is set. */
export const PAPER_BOOK = [
  { mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", symbol: "BONK", name: "Bonk", positionUsd: 2500 },
  { mint: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm", symbol: "WIF", name: "dogwifhat", positionUsd: 2500 },
  { mint: "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr", symbol: "POPCAT", name: "Popcat", positionUsd: 2500 },
  { mint: "ukHH6c7mMyiWCf1b9pnWe25TSpkDDt3H5pQZgZ74J82", symbol: "BOME", name: "BOOK OF MEME", positionUsd: 2500 },
] as const;

export type MarketParts = {
  mint: string;
  meta: TokenMeta;
  balanceTokens: number;
  pool: PoolSnap | null;
  candles: Candle[];
  holders: Holder[];
  netChange: Record<string, number>;
  liquidity: LiquiditySums;
  quotes: Quote[] | null;
  impactSource: ImpactSource;
  /** Bonding curve or graduated, from the pool DEX ids CoinGecko returned. */
  launch?: LaunchStage | null;
  /** One page of the main pool's trades over the last day, for the volume concentration check. Null when not fetched. */
  trades?: PoolTrades | null;
  /** Token-2022 transfer fee read from the chain. Missing when the server did not read it (sample book). */
  transferFee?: FeeRead;
  /** Whether StonkFun was asked about this coin: "stonkfun" when it launched it, "unavailable" when it did not answer. Missing when not asked. */
  launchCheck?: "stonkfun" | "none" | "unavailable";
  /** Largest single trade in the main pool over the last hour, in USD. */
  largestTradeH1Usd?: number | null;
  /** Where each figure came from. Missing for sample rows. */
  sources?: RowSources;
};

/** The transfer tax a sale of this token pays, and whether its quotes already include it. Null for no tax. */
export function saleTax(parts: MarketParts): TaxOnSale | null {
  const quotes = quotesFor(parts);
  const fromJupiter = !!(parts.quotes && parts.quotes.length) && parts.impactSource === "jupiter";
  return taxOnSale(parts.transferFee?.fee ?? null, quotes, fromJupiter, parts.pool?.priceUsd ?? 0);
}

export function quotesFor(parts: MarketParts): Quote[] {
  const price = parts.pool?.priceUsd ?? 0;
  if (parts.quotes && parts.quotes.length) return parts.quotes;
  const reserve = parts.pool?.reserveUsd ?? 0;
  // A zero reserve is not a pool. Inventing a 100% haircut from it would be a wrong number.
  if (!(price > 0) || !(parts.balanceTokens > 0) || !(reserve > 0)) return [];
  return paperQuotes(parts.balanceTokens, price, reserve);
}

/**
 * Guards that would hold a sale of this token right now, by the same limits a run checks before each
 * tranche: net LP removal over the LP pull limit, a flagged holder race, and the StonkFun launch cooldown.
 */
export function guardHolds(
  row: { holder: HolderRace | null; lpRemovedPct: number | null },
  launch: LaunchStage | null | undefined,
  now: number,
): string[] {
  const held: string[] = [];
  if (row.lpRemovedPct !== null && row.lpRemovedPct > LP_PULL_LIMIT_PCT) held.push("LP pull");
  if (row.holder?.flagged) held.push("Holder race");
  if (launch?.launchpad === "StonkFun" && launch.stage === "graduated" && launch.graduatedAt) {
    if (launchCooldown({ graduatedAt: launch.graduatedAt, now: new Date(now).toISOString(), stopLossFired: false }).block) held.push("Cooldown");
  }
  return held;
}

/** The risk chip inputs from CoinGecko token info, as sent on the token screen. */
export function securityOf(meta: Pick<TokenMeta, "mintAuthority" | "freezeAuthority" | "honeypot">): TokenSecurity {
  return { mintAuthority: meta.mintAuthority, freezeAuthority: meta.freezeAuthority, honeypot: meta.honeypot };
}

export function assembleRow(parts: MarketParts, now: number = Date.now()): Omit<ExitRow, "quoteRank" | "exitRank" | "harderThanQuote"> {
  const price = parts.pool?.priceUsd ?? 0;
  const quotes = quotesFor(parts);
  const source: ImpactSource = parts.quotes && parts.quotes.length ? parts.impactSource : "paper-reserve";
  const race = parts.holders.length ? holderRace(parts.holders, parts.netChange) : null;
  const lp = netLpRemovedPct(parts.liquidity, parts.pool?.reserveUsd ?? null);
  const row = buildExitRow({
    mint: parts.mint,
    symbol: parts.meta.symbol,
    name: parts.meta.name,
    balanceTokens: parts.balanceTokens,
    priceUsd: price,
    quotes,
    impactSource: source,
    candles: parts.candles,
    reserveUsd: parts.pool?.reserveUsd ?? null,
    volumeH1Usd: parts.pool?.volumeH1Usd ?? null,
    volumeH24Usd: parts.pool?.volumeH24Usd ?? null,
    priceChange1hPct: parts.pool?.change1hPct ?? null,
    priceChange24hPct: parts.pool?.change24hPct ?? null,
    poolAddress: parts.pool?.address ?? null,
    holder: race,
    lpRemovedPct: lp,
  });
  // The transfer tax comes out of the real sell value once. Rows without a fee read keep their old shape.
  return { ...taxRow(row, parts.transferFee, saleTax(parts)), heldBy: guardHolds(row, parts.launch, now), security: securityOf(parts.meta), ...(parts.sources ? { sources: parts.sources } : {}) };
}

/** Net liquidity removed in the sample window, as a percent of depth before that removal. */
export function netLpRemovedPct(
  liquidity: { removedUsd: number; addedUsd: number } | null | undefined,
  reserveUsd: number | null | undefined,
): number | null {
  if (!liquidity || reserveUsd === null || reserveUsd === undefined || !(reserveUsd >= 0)) return null;
  const net = liquidity.removedUsd - liquidity.addedUsd;
  const before = reserveUsd + Math.max(0, net);
  return before > 0 ? (100 * Math.max(0, net)) / before : 0;
}

export function rankRows(rows: Array<Omit<ExitRow, "quoteRank" | "exitRank" | "harderThanQuote">>): ExitRow[] {
  return rankLadder(rows);
}

/** Flat hourly volume when CoinGecko returned no candles, so a plan can still be capped by the 24h figure. */
export function hourlyForPlan(row: ExitRow, candles: Candle[]): { hourlyUsd: number[]; assumed: boolean } {
  if (candles.length > 0) return { hourlyUsd: volumeProfile(candles).hourlyUsd, assumed: false };
  const daily = row.volumeH24Usd ?? 0;
  return { hourlyUsd: new Array<number>(24).fill(daily / 24), assumed: true };
}

/**
 * Sample book computed with the same math, for tests and for a proxy that has no key yet.
 * It is not live CoinGecko data.
 */
export function fixtureCatalog(): MarketParts[] {
  const hour = 1_700_000_000;
  const calmCandles: Candle[] = Array.from({ length: 48 }, (_, i) => [hour + i * 3600, 1, 1, 1, 1, 400]);
  const thinCandles: Candle[] = Array.from({ length: 48 }, (_, i) => [hour + i * 3600, 0.01, 0.01, 0.01, 0.01, 80]);
  const slowCandles: Candle[] = Array.from({ length: 48 }, (_, i) => [hour + i * 3600, 0.2, 0.2, 0.2, 0.2, 40]);
  const calmParts: MarketParts = {
    mint: "CalmMint111111111111111111111111111111111",
    meta: { symbol: "CALM", name: "Calm Pool", decimals: 6, mintAuthority: null, freezeAuthority: null, honeypot: "false" },
    balanceTokens: 2_000,
    pool: { address: "calm-pool", name: "CALM/SOL", dex: "raydium", priceUsd: 1, reserveUsd: 130_000, volumeH1Usd: 400, volumeH24Usd: 9_600 },
    candles: calmCandles,
    holders: [{ address: "h1", label: null, amount: 100, percentage: 5 }],
    netChange: {},
    liquidity: { addedUsd: 1000, removedUsd: 200, removeEvents: 1 },
    quotes: null,
    impactSource: "paper-reserve",
  };
  const thinParts: MarketParts = {
    mint: "ThinMint111111111111111111111111111111111",
    meta: { symbol: "THIN", name: "Thin Pool", decimals: 6, mintAuthority: "still-set", freezeAuthority: null, honeypot: "false" },
    balanceTokens: 1_000_000,
    pool: { address: "thin-pool", name: "THIN/SOL", dex: "orca", priceUsd: 0.01, reserveUsd: 8_000, volumeH1Usd: 80, volumeH24Usd: 2_000, change1hPct: -8, change24hPct: -22 },
    candles: thinCandles,
    holders: [
      { address: "whale", label: null, amount: 4_000_000, percentage: 18 },
      { address: "lp", label: "orca pool", amount: 9_000_000, percentage: 40 },
    ],
    netChange: { whale: -1_500_000 },
    liquidity: { addedUsd: 0, removedUsd: 2_500, removeEvents: 2 },
    quotes: null,
    impactSource: "paper-reserve",
  };
  const slow: MarketParts = {
    mint: "SlowMint111111111111111111111111111111111",
    meta: { symbol: "SLOW", name: "Slow Volume", decimals: 9, mintAuthority: null, freezeAuthority: null, honeypot: "false" },
    balanceTokens: 10_000,
    pool: { address: "slow-pool", name: "SLOW/SOL", dex: "meteora", priceUsd: 0.2, reserveUsd: 50_000_000, volumeH1Usd: 40, volumeH24Usd: 960 },
    candles: slowCandles,
    holders: [{ address: "s1", label: null, amount: 200_000, percentage: 12 }],
    netChange: { s1: -80_000 },
    liquidity: { addedUsd: 100, removedUsd: 50, removeEvents: 1 },
    quotes: null,
    impactSource: "paper-reserve",
  };
  return [calmParts, thinParts, slow];
}

export function fixtureRows(): ExitRow[] {
  return rankRows(fixtureCatalog().map((parts) => assembleRow(parts)));
}
