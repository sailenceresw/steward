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
  | "holderAlarm";

export type GuardTrailEntry = {
  guard: GuardName;
  pass: boolean;
  detail: string;
  unavailable?: boolean;
};

export type GuardOutcome =
  | { pass: true; trail: GuardTrailEntry[] }
  | { pass: false; guard: GuardName; reason: string; action: "block" | "pause"; trail: GuardTrailEntry[] };
