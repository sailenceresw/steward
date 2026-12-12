import { describe, expect, it } from "vitest";
import {
  BudgetSpent,
  CallBudget,
  SKIP_NO_VOLUME,
  SKIP_NOT_IN_MARKETS,
  SKIP_SHORT_HISTORY,
  SKIP_NO_ANSWER,
  isTransient,
  keyBasis,
  keyCheck,
  marketBand,
  planExitCostPct,
  screenCoin,
  summariseAll,
  toCsv,
  type AllRow,
} from "../src/backtest-all";

const row = (over: Partial<AllRow> = {}): AllRow => ({
  mint: "M",
  symbol: "T",
  band: "$1M-$5M",
  marketCapUsd: 2e6,
  poolAddress: "P",
  oneSwapKeptPct: 90,
  oneSwapExitCostPct: 10,
  oneSwapQuoted: true,
  planExitCostPct: 1,
  planSoldPct: 100,
  planVsSellAllBps: 0,
  naiveVsSellAllBps: 0,
  holdVsSellAllBps: 0,
  ...over,
});

describe("marketBand", () => {
  it("puts a market cap in the same bands as the 14-token sample, plus the ends", () => {
    expect(marketBand(5e5)).toBe("<$1M");
    expect(marketBand(1e6)).toBe("$1M-$5M");
    expect(marketBand(1.9e7)).toBe("$5M-$20M");
    expect(marketBand(4.9e7)).toBe("$20M-$50M");
    expect(marketBand(5e7)).toBe("$50M+");
    expect(marketBand(null)).toBe("unknown");
    expect(marketBand(0)).toBe("unknown");
  });
});

describe("screenCoin", () => {
  const base = { id: "x", symbol: "x", market_cap: 3e6, total_volume: 1000, price_change_percentage_7d_in_currency: -4 };
  it("keeps a coin with volume and a week of history", () => {
    expect(screenCoin(base)).toEqual({ pass: true, band: "$1M-$5M", marketCapUsd: 3e6 });
  });
  it("skips with a reason", () => {
    expect(screenCoin(undefined)).toEqual({ pass: false, reason: SKIP_NOT_IN_MARKETS });
    expect(screenCoin({ ...base, total_volume: 0 })).toEqual({ pass: false, reason: SKIP_NO_VOLUME });
    expect(screenCoin({ ...base, total_volume: null })).toEqual({ pass: false, reason: SKIP_NO_VOLUME });
    expect(screenCoin({ ...base, price_change_percentage_7d_in_currency: null })).toEqual({ pass: false, reason: SKIP_SHORT_HISTORY });
  });
  it("keeps a coin with no market cap in the unknown band", () => {
    expect(screenCoin({ ...base, market_cap: 0 })).toEqual({ pass: true, band: "unknown", marketCapUsd: null });
  });
});

describe("CallBudget", () => {
  it("stops at --max-calls", () => {
    const b = new CallBudget(2);
    b.check();
    b.count(1);
    b.check();
    b.count(0);
    b.check();
    b.count(1);
    expect(b.spent).toBe(2);
    expect(b.left).toBe(0);
    expect(() => b.check()).toThrow(BudgetSpent);
  });
});

describe("keyCheck", () => {
  const now = new Date("2026-12-11T12:00:00Z");
  const expires = new Date("2026-12-31T00:00:00Z");
  it("lets an Analyst key with enough calls start", () => {
    expect(keyCheck({ plan: "Analyst", current_remaining_monthly_calls: 400_000 }, 30_000, now, expires)).toBeNull();
  });
  it("lets a key with the Analyst allowance start whatever its plan is called", () => {
    const info = { plan: "Other", monthly_call_credit: 500_000, current_remaining_monthly_calls: 494_894 };
    expect(keyCheck(info, 30_000, now, expires)).toBeNull();
    expect(keyBasis(info)).toBe("monthly_call_credit 500000");
    expect(keyBasis({ plan: "Analyst" })).toBe("plan Analyst");
  });
  it("stops on another plan, an expired key or too few calls", () => {
    expect(keyCheck({ plan: "Demo" }, 10, now, expires)).toMatch(/not Analyst/);
    expect(keyCheck({ plan: "Other", monthly_call_credit: 10_000 }, 10, now, expires)).toMatch(/not Analyst/);
    expect(keyCheck({ plan: "Analyst" }, 10, new Date("2027-01-01"), expires)).toMatch(/expired/);
    expect(keyCheck({ plan: "Analyst", current_remaining_monthly_calls: 5 }, 10, now, expires)).toMatch(/Only 5 calls left/);
  });
});

describe("planExitCostPct", () => {
  it("weights each sale's impact by its dollar size", () => {
    const pct = planExitCostPct([
      { soldTokens: 100, priceUsd: 1, impactBps: 100 },
      { soldTokens: 300, priceUsd: 1, impactBps: 200 },
    ]);
    expect(pct).toBeCloseTo(1.75);
    expect(planExitCostPct([{ soldTokens: 0, priceUsd: 1, impactBps: 50 }])).toBeNull();
  });
});

describe("summariseAll", () => {
  it("counts tested, skipped by reason, crushed and medians, overall and by band", () => {
    const rows = [
      row({ oneSwapKeptPct: 20, oneSwapExitCostPct: 80, planExitCostPct: 1 }),
      row({ oneSwapKeptPct: 40, oneSwapExitCostPct: 60, planExitCostPct: 2 }),
      row({ band: "$50M+", oneSwapKeptPct: 99, oneSwapExitCostPct: 1, planExitCostPct: null }),
    ];
    const s = summariseAll(10, rows, [
      { mint: "a", symbol: "A", band: null, step: "screen", reason: SKIP_NO_VOLUME },
      { mint: "b", symbol: "B", band: null, step: "screen", reason: SKIP_NO_VOLUME },
      { mint: "c", symbol: "C", band: "$1M-$5M", step: "backtest", reason: "No pool for this token on Coingecko" },
    ], 4);
    expect(s.listed).toBe(10);
    expect(s.tested).toBe(3);
    expect(s.skipped).toBe(3);
    expect(s.notRun).toBe(4);
    expect(s.skippedByReason[SKIP_NO_VOLUME]).toBe(2);
    expect(s.crushed).toBe(2);
    expect(s.crushedSharePct).toBeCloseTo(66.67, 1);
    expect(s.medianOneSwapExitCostPct).toBe(60);
    expect(s.medianPlanExitCostPct).toBe(1.5);
    expect(s.byBand["$1M-$5M"]?.tested).toBe(2);
    expect(s.byBand["$50M+"]?.crushed).toBe(0);
    expect(s.byBand["<$1M"]).toBeUndefined();
  });
});

describe("toCsv", () => {
  it("writes a header and one rounded line per row, quoting where needed", () => {
    const csv = toCsv([row({ symbol: 'A,"B"', oneSwapExitCostPct: 12.3456, planExitCostPct: null })]);
    const [head, line] = csv.trim().split("\n");
    expect(head.startsWith("mint,symbol,band,")).toBe(true);
    expect(line).toContain('"A,""B"""');
    expect(line).toContain(",12.35,");
    expect(line.split(",").length).toBeGreaterThan(10);
  });
});

describe("isTransient", () => {
  it("retries timeouts, rate limits and server errors", () => {
    for (const r of [SKIP_NO_ANSWER, "This operation was aborted", "HTTP 408 from https://x: timed out", "HTTP 429 from https://x", "HTTP 503 from https://x", "fetch failed"]) expect(isTransient(r)).toBe(true);
  });
  it("keeps skips that are about the token", () => {
    for (const r of [SKIP_NO_VOLUME, SKIP_SHORT_HISTORY, "No pool for this token on Coingecko", "HTTP 404 from https://x"]) expect(isTransient(r)).toBe(false);
  });
});
