// Shared types for the deterministic core. No I/O and no clock reads live in this package.

export type Provider = "coingecko" | "jupiter" | "solana" | "steward";

export type Source = {
  provider: Provider;
  endpoint: string;
  params: Record<string, string>;
  fetchedAt: string;
};

export type Unit =
  | "usd"
  | "price"
  | "bps"
  | "pct"
  | "pp"
  | "days"
  | "hours"
  | "tokens"
  | "count"
  | "ratio"
  | "time";

/** A value with its provenance. Derived values carry the ids they were computed from. */
export type Sourced<T> = {
  id: string;
  value: T;
  source: Source;
  unit?: Unit;
  label?: string;
  derivedFrom?: string[];
  estimate?: boolean;
};

export type Quote = {
  inputMint: string;
  outputMint: string;
  inTokens: number;
  outUsd: number;
  jupiterImpactPct: number | null;
  router: string;
  feeBps: number;
};

export type Mandate = {
  tokenMint: string;
  sellFraction: number;
  deadlineHours: number;
  maxImpactBps: number;
  maxParticipationPct: number;
  minPriceUsd?: number;
  mode: "paper" | "live";
};

export type Tranche = {
  index: number;
  at: string;
  sizeTokens: number;
  expectedImpactBps: number;
  poolAddress: string;
};

export type GuardResult =
  | { pass: true }
  | { pass: false; guard: string; reason: string; action?: "block" | "pause" };

/** [unix seconds, open, high, low, close, volume USD] */
export type Candle = [number, number, number, number, number, number];

export type Holder = {
  address: string;
  label: string | null;
  amount: number;
  percentage: number;
};

export type PoolTrade = {
  ts: number;
  kind: "buy" | "sell";
  tokenPriceUsd: number;
  tokenAmount: number;
  volumeUsd: number;
  trader: string;
};

export type LiquidityEvent = {
  ts: number;
  kind: "add" | "remove";
  volumeUsd: number;
};
