// Shared types for the deterministic core. No I/O and no clock reads live in this package.

export type Provider = "coingecko" | "jupiter" | "solana" | "stonkfun" | "steward";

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
  /** Jupiter's own slippage estimate for this order, in bps, when it returns one. */
  slippageBps?: number | null;
};

export type Mandate = {
  tokenMint: string;
  sellFraction: number;
  deadlineHours: number;
  maxImpactBps: number;
  maxParticipationPct: number;
  minPriceUsd?: number;
  mode: "paper" | "live";
  /** When set, the run waits and starts selling only once this fires. */
  trigger?: ExitTrigger;
};

/**
 * A start condition for an armed exit. Any one condition fires it, so a take-profit level and a
 * stop-loss level on the same run act as one-cancels-other. The deadline then counts from the
 * moment it fires, and the run ends without selling if the watch window closes first.
 */
export type ExitTrigger = {
  /** Fires when both the Coingecko pool price and a Jupiter quote are under this price. */
  priceBelowUsd?: number;
  /** Take profit: fires when both the Coingecko pool price and a Jupiter quote are above this price. */
  priceAboveUsd?: number;
  /** Trailing stop: fires when both prices are this many percent under the highest price since arming. */
  trailingPct?: number;
  /** Fires when the token's creator wallet, as Coingecko names it, has sold the token since arming. */
  onDevSell?: boolean;
  /** Fires when the top holders cut their share past the holder alarm line. */
  onHolderAlarm?: boolean;
  /** How long to watch, counted from when the run is armed. */
  watchHours: number;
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
