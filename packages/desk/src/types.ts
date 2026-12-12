import type { TokenSecurity } from "./security";
/** [unix seconds, open, high, low, close, volume USD] */
export type Candle = [number, number, number, number, number, number];

export type Quote = { inTokens: number; outUsd: number };

export type Holder = {
  address: string;
  label: string | null;
  amount: number;
  percentage: number;
};

export type ImpactSource = "jupiter" | "paper-reserve";

export type HolderRace = {
  shareNowPct: number;
  shareThenPct: number;
  deltaPp: number;
  sellers: number;
  considered: number;
  flagged: boolean;
};

/** Where one figure came from, for the phone's source sheet. */
export type FigureSource = {
  provider: "CoinGecko" | "Jupiter" | "Solana RPC";
  /** The request path, with the pool or mint in it. Never a key: keys travel in headers. */
  endpoint: string;
  pool: string | null;
  /** When the provider answered. A cached answer keeps the time of the call that filled the cache. Null when unknown. */
  fetchedAt: string | null;
  note?: string;
};

/** The source of each figure on a row. A key is missing when that figure had no outside source. */
export type RowSources = Partial<Record<"price" | "cashOut" | "liquidity" | "candles" | "holders" | "lp" | "security" | "tax", FigureSource>>;

export type ExitRow = {
  mint: string;
  symbol: string;
  name: string;
  balanceTokens: number;
  priceUsd: number;
  quotedUsd: number;
  realisableUsd: number | null;
  haircutBps: number | null;
  impactAtFullBps: number | null;
  daysToExit: number | null;
  dailyCapacityUsd: number | null;
  reserveUsd: number | null;
  volumeH1Usd: number | null;
  volumeH24Usd: number | null;
  /** CoinGecko pool price change, percent. Null when the pool payload did not include it. */
  priceChange1hPct?: number | null;
  priceChange24hPct?: number | null;
  poolAddress: string | null;
  holder: HolderRace | null;
  lpRemovedPct: number | null;
  impactSource: ImpactSource;
  /** Token-2022 transfer tax rate in bps: 0 for none, null when the chain read failed. Missing from an older server. */
  transferTaxBps?: number | null;
  /** USD the transfer tax takes from selling the whole position. */
  transferTaxUsd?: number | null;
  /** Mint authority, freeze authority and honeypot flag from CoinGecko token info. Missing from an older server. */
  security?: TokenSecurity | null;
  /** Where each figure came from. Missing from an older server and from sample rows. */
  sources?: RowSources;
  /** Guards that would hold a sale of this token right now: "LP pull", "Holder race", "Cooldown". Empty for none, missing from an older server. */
  heldBy?: string[];
  quoteRank: number;
  exitRank: number;
  harderThanQuote: boolean;
};

export type Mandate = {
  tokenMint: string;
  sellFraction: number;
  deadlineHours: number;
  maxImpactBps: number;
  maxParticipationPct: number;
  minPriceUsd?: number;
  mode: "judge" | "live";
  /** Wait for this before selling. The deadline then counts from when it fires. Same shape as `@steward/core`. */
  trigger?: ExitTrigger;
};

/** A start condition for an armed exit. Any one condition fires it. Same shape as `@steward/core`. */
export type ExitTrigger = {
  priceBelowUsd?: number;
  priceAboveUsd?: number;
  trailingPct?: number;
  onDevSell?: boolean;
  onHolderAlarm?: boolean;
  /** How long to watch, counted from when the run is armed. */
  watchHours: number;
};

export type Tranche = {
  index: number;
  at: string;
  sizeTokens: number;
  expectedImpactBps: number;
  expectedOutUsd: number;
  poolAddress: string;
};

export type GuardName =
  | "killSwitch"
  | "deadline"
  | "priceGap"
  | "minPrice"
  | "impactCap"
  | "participationCap"
  | "lpPull"
  | "holderAlarm"
  /** Only on a StonkFun coin: holds scheduled sales for 20 minutes after it graduates. */
  | "launchCooldown";

/** The name of each check as people read it. The same names as the Replay and the Desk log. */
export const GUARD_LABELS: Record<GuardName, string> = {
  killSwitch: "Kill switch",
  deadline: "Deadline",
  priceGap: "Price check",
  minPrice: "Price floor",
  impactCap: "Impact limit",
  participationCap: "Volume share",
  lpPull: "LP pull alarm",
  holderAlarm: "Holder alarm",
  launchCooldown: "Launch cooldown",
};

export type GuardTrailEntry = {
  guard: GuardName;
  pass: boolean;
  detail: string;
  unavailable?: boolean;
};

export type GuardOutcome =
  | { pass: true; trail: GuardTrailEntry[] }
  | { pass: false; guard: GuardName; reason: string; action: "block" | "pause"; trail: GuardTrailEntry[] };
