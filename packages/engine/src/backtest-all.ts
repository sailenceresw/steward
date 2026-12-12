// Pure parts of the all-tokens backtest (scripts/results-all.ts): the cheap screen, market-cap
// bands, the call budget, per-row figures, the summary and the CSV. No network here, so each
// rule can be tested on its own.

export type Band = "<$1M" | "$1M-$5M" | "$5M-$20M" | "$20M-$50M" | "$50M+" | "unknown";
export const BANDS: Band[] = ["<$1M", "$1M-$5M", "$5M-$20M", "$20M-$50M", "$50M+", "unknown"];

export function marketBand(marketCapUsd: number | null | undefined): Band {
  if (marketCapUsd === null || marketCapUsd === undefined || !Number.isFinite(marketCapUsd) || marketCapUsd <= 0) return "unknown";
  if (marketCapUsd < 1e6) return "<$1M";
  if (marketCapUsd < 5e6) return "$1M-$5M";
  if (marketCapUsd < 2e7) return "$5M-$20M";
  if (marketCapUsd < 5e7) return "$20M-$50M";
  return "$50M+";
}

/** The fields of a /coins/markets row the screen reads. */
export type MarketRow = {
  id: string;
  symbol: string;
  market_cap?: number | null;
  total_volume?: number | null;
  price_change_percentage_7d_in_currency?: number | null;
};

export const SKIP_NOT_IN_MARKETS = "CoinGecko returned no market data for this coin";
export const SKIP_NO_VOLUME = "No trading volume in the last 24 hours, so no pool to sell into";
export const SKIP_SHORT_HISTORY = "Less than 7 days of price history on CoinGecko";

export const SKIP_NO_ANSWER = "A data provider did not answer in time";

/** A timeout, rate limit or server error says nothing about the token, so it is tried again on the next run. */
export function isTransient(reason: string): boolean {
  return reason === SKIP_NO_ANSWER || /aborted|timed? ?out|fetch failed|ECONNRESET|HTTP (408|429|5\d\d)\b/i.test(reason);
}

export type Screened = { pass: true; band: Band; marketCapUsd: number | null } | { pass: false; reason: string };

/**
 * Step 1, about one call per 250 coins. A coin with no 24h volume has no pool to sell into,
 * and one with no 7-day price change has under a week of history, so neither can be replayed.
 * Whether it has a Solana pool with candles is only known in step 2, which logs its own reason.
 */
export function screenCoin(row: MarketRow | undefined): Screened {
  if (!row) return { pass: false, reason: SKIP_NOT_IN_MARKETS };
  if (!(Number(row.total_volume) > 0)) return { pass: false, reason: SKIP_NO_VOLUME };
  const change = row.price_change_percentage_7d_in_currency;
  if (change === null || change === undefined || !Number.isFinite(change)) return { pass: false, reason: SKIP_SHORT_HISTORY };
  const cap = Number(row.market_cap);
  return { pass: true, band: marketBand(cap), marketCapUsd: Number.isFinite(cap) && cap > 0 ? cap : null };
}

/** Raised when the next CoinGecko call would pass --max-calls. The run stops cleanly. */
export class BudgetSpent extends Error {
  constructor(readonly max: number) {
    super(`Reached --max-calls ${max}`);
  }
}

/** Counts real CoinGecko calls against --max-calls. Cache hits are not counted. */
export class CallBudget {
  private used = 0;
  constructor(readonly max: number) {}
  get spent() {
    return this.used;
  }
  get left() {
    return Math.max(0, this.max - this.used);
  }
  /** Call before a request that may reach CoinGecko. Throws BudgetSpent when none are left. */
  check() {
    if (this.used >= this.max) throw new BudgetSpent(this.max);
  }
  /** Call after it, with how many real calls it made. */
  count(n: number) {
    this.used += n;
  }
}

/** What GET /key says about the plan. */
export type KeyInfo = { plan?: string; monthly_call_credit?: number; current_remaining_monthly_calls?: number };

/** The monthly call credit of an Analyst key. Some keys report another plan name with this allowance. */
export const ANALYST_MONTHLY_CREDIT = 500_000;

/** Why the key counts as Analyst-sized, or null when it does not. */
export function keyBasis(info: KeyInfo): string | null {
  if (info.plan && /analyst/i.test(info.plan)) return `plan ${info.plan}`;
  const credit = Number(info.monthly_call_credit);
  if (Number.isFinite(credit) && credit >= ANALYST_MONTHLY_CREDIT) return `monthly_call_credit ${credit}`;
  return null;
}

/** Null when the run may start, otherwise why not. */
export function keyCheck(info: KeyInfo, maxCalls: number, now: Date, expires: Date): string | null {
  if (!keyBasis(info)) {
    return `The key's plan is ${info.plan ?? "unknown"} with ${info.monthly_call_credit ?? "unknown"} calls a month, not Analyst or ${ANALYST_MONTHLY_CREDIT}`;
  }
  if (now.getTime() >= expires.getTime()) return `The key expired on ${expires.toISOString().slice(0, 10)}`;
  const left = Number(info.current_remaining_monthly_calls);
  if (Number.isFinite(left) && left < maxCalls) return `Only ${left} calls left this month, less than --max-calls ${maxCalls}`;
  return null;
}

type ReplayStep = { soldTokens: number; priceUsd: number; impactBps: number };

/** Dollar-weighted price impact the plan paid over its replayed sales, in percent. Null when it sold nothing. */
export function planExitCostPct(replay: ReplayStep[]): number | null {
  let value = 0;
  let cost = 0;
  for (const r of replay) {
    const v = r.soldTokens * r.priceUsd;
    value += v;
    cost += (v * r.impactBps) / 10_000;
  }
  return value > 0 ? (100 * cost) / value : null;
}

export type AllRow = {
  mint: string;
  symbol: string;
  band: Band;
  marketCapUsd: number | null;
  poolAddress: string;
  /** Share of the bag one swap at the start keeps, in percent. */
  oneSwapKeptPct: number;
  /** Exit cost of one swap at the start, in percent of the bag. */
  oneSwapExitCostPct: number;
  /** True when Jupiter quoted the full size; false when the loss is extrapolated from its largest quote. */
  oneSwapQuoted: boolean;
  /** Exit cost the plan paid on what it sold, in percent. Null when it sold nothing. */
  planExitCostPct: number | null;
  /** Share of the bag the plan sold by the deadline, in percent. */
  planSoldPct: number;
  planVsSellAllBps: number;
  naiveVsSellAllBps: number;
  holdVsSellAllBps: number;
};

export type AllSkip = { mint: string; symbol: string; band: Band | null; step: "screen" | "backtest"; reason: string };

const median = (xs: number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export type BandSummary = {
  tested: number;
  crushed: number;
  crushedSharePct: number | null;
  medianOneSwapExitCostPct: number | null;
  medianPlanExitCostPct: number | null;
};

function bandSummary(rows: AllRow[]): BandSummary {
  const crushed = rows.filter((r) => r.oneSwapKeptPct < 50).length;
  return {
    tested: rows.length,
    crushed,
    crushedSharePct: rows.length ? (100 * crushed) / rows.length : null,
    medianOneSwapExitCostPct: median(rows.map((r) => r.oneSwapExitCostPct)),
    medianPlanExitCostPct: median(rows.map((r) => r.planExitCostPct).filter((v): v is number => v !== null)),
  };
}

export type AllSummary = BandSummary & {
  listed: number;
  skipped: number;
  skippedByReason: Record<string, number>;
  notRun: number;
  byBand: Partial<Record<Band, BandSummary>>;
};

/**
 * Counts for the README and the phone card. "Crushed" means one swap kept under half the bag.
 * notRun counts tokens that passed the screen but were not reached before --max-calls.
 */
export function summariseAll(listed: number, rows: AllRow[], skipped: AllSkip[], notRun: number): AllSummary {
  const skippedByReason: Record<string, number> = {};
  for (const s of skipped) skippedByReason[s.reason] = (skippedByReason[s.reason] ?? 0) + 1;
  const byBand: Partial<Record<Band, BandSummary>> = {};
  for (const band of BANDS) {
    const inBand = rows.filter((r) => r.band === band);
    if (inBand.length) byBand[band] = bandSummary(inBand);
  }
  return { listed, skipped: skipped.length, skippedByReason, notRun, ...bandSummary(rows), byBand };
}

const CSV_COLUMNS: Array<keyof AllRow> = [
  "mint",
  "symbol",
  "band",
  "marketCapUsd",
  "poolAddress",
  "oneSwapKeptPct",
  "oneSwapExitCostPct",
  "oneSwapQuoted",
  "planExitCostPct",
  "planSoldPct",
  "planVsSellAllBps",
  "naiveVsSellAllBps",
  "holdVsSellAllBps",
];

function csvCell(v: unknown): string {
  if (v === null || v === undefined) return "";
  const s = typeof v === "number" ? String(Math.round(v * 100) / 100) : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows: AllRow[]): string {
  return [CSV_COLUMNS.join(","), ...rows.map((r) => CSV_COLUMNS.map((c) => csvCell(r[c])).join(","))].join("\n") + "\n";
}
