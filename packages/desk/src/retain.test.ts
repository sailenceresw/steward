import { describe, expect, it } from "vitest";
import { paperQuotes, ImpactCurve } from "./impact";
import { addToPool, allowanceSentence, bedAndBreakfastWarning, CGT, disposeFromPool, estimateCgt, sameDayWarning, taxYearStartUtc } from "./cgt";
import { classifyAccount, compareLadder, evaluateAlert, explainDump, priceLadder, readTokenAccount, riskScore, splitTokens } from "./retain";

describe("cgt", () => {
  it("matches the 2026/27 GOV.UK basic-rate example", () => {
    const pool = addToPool({ tokens: 0, costGbp: 0 }, 100, 0);
    const estimate = estimateCgt({
      proceedsGbp: 12_600,
      pool,
      tokensSold: 100,
      gainsAlreadyGbp: 0,
      taxableIncomeGbp: 20_000,
      rate: "basic",
    });
    expect(estimate.gainGbp).toBeCloseTo(12_600);
    expect(estimate.allowanceLeftGbp).toBe(CGT.annualExemptGbp);
    expect(estimate.taxableGbp).toBeCloseTo(9_600);
    expect(estimate.taxGbp).toBeCloseTo(1_728);
    expect(estimate.rate).toBe("basic");
  });

  it("uses the Section 104 average and keeps the remainder", () => {
    const pool = addToPool(addToPool({ tokens: 0, costGbp: 0 }, 100, 200), 100, 400);
    const sold = disposeFromPool(pool, 50, 250);
    expect(sold.costGbp).toBeCloseTo(150);
    expect(sold.gainGbp).toBeCloseTo(100);
    expect(sold.remaining.tokens).toBeCloseTo(150);
    expect(sold.remaining.costGbp).toBeCloseTo(450);
  });

  it("says what fraction stays under the allowance", () => {
    const estimate = estimateCgt({
      proceedsGbp: 8_500,
      pool: { tokens: 10, costGbp: 0 },
      tokensSold: 10,
      gainsAlreadyGbp: 0,
      taxableIncomeGbp: 0,
      rate: "higher",
    });
    expect(estimate.fractionUnderAllowance).toBeCloseTo(3_000 / 8_500);
    expect(allowanceSentence(estimate)).toMatch(/35%/);
    expect(estimate.taxGbp).toBeCloseTo((8_500 - 3_000) * 0.24);
  });

  it("matches a same-day buy before the pool, so the gain is −£50 not £150", () => {
    const pool = { tokens: 1_000, costGbp: 1_000 };
    const wrong = estimateCgt({
      proceedsGbp: 250,
      pool,
      tokensSold: 100,
      gainsAlreadyGbp: 0,
      taxableIncomeGbp: 0,
      rate: "higher",
      saleAt: "2026-12-07T15:00:00.000Z",
    });
    expect(wrong.gainGbp).toBeCloseTo(150);
    const matched = estimateCgt({
      proceedsGbp: 250,
      pool,
      tokensSold: 100,
      gainsAlreadyGbp: 0,
      taxableIncomeGbp: 0,
      rate: "higher",
      saleAt: "2026-12-07T15:00:00.000Z",
      acquisitions: [{ at: "2026-12-07T09:00:00.000Z", tokens: 100, costGbp: 300 }],
    });
    expect(matched.gainGbp).toBeCloseTo(-50);
    expect(matched.costGbp).toBeCloseTo(300);
  });

  it("matches a buy in the next 30 days before the Section 104 pool", () => {
    const pool = { tokens: 100, costGbp: 100 };
    const matched = estimateCgt({
      proceedsGbp: 50,
      pool,
      tokensSold: 10,
      gainsAlreadyGbp: 0,
      taxableIncomeGbp: 0,
      rate: "higher",
      saleAt: "2026-12-01T12:00:00.000Z",
      acquisitions: [{ at: "2026-12-06T12:00:00.000Z", tokens: 10, costGbp: 80 }],
    });
    expect(matched.gainGbp).toBeCloseTo(-30);
    expect(matched.costGbp).toBeCloseTo(80);
    expect(matched.warnings.join(" ")).toMatch(/30-day/);
  });

  it("keeps a Section 104-only gain of £150 when no same-day or 30-day buy is known", () => {
    const pool = addToPool({ tokens: 0, costGbp: 0 }, 100, 100);
    const estimate = estimateCgt({
      proceedsGbp: 200,
      pool,
      tokensSold: 50,
      gainsAlreadyGbp: 0,
      taxableIncomeGbp: 0,
      rate: "higher",
      saleAt: "2026-12-07T12:00:00.000Z",
    });
    expect(estimate.costGbp).toBeCloseTo(50);
    expect(estimate.gainGbp).toBeCloseTo(150);
    expect(estimate.warnings.join(" ")).toMatch(/30 days/);
  });

  it("sets a current-year loss against the gain before the £3,000 allowance", () => {
    const estimate = estimateCgt({
      proceedsGbp: 3_500,
      pool: { tokens: 1, costGbp: 0 },
      tokensSold: 1,
      gainsAlreadyGbp: -1_000,
      taxableIncomeGbp: 0,
      rate: "higher",
    });
    expect(estimate.gainGbp).toBeCloseTo(3_500);
    expect(estimate.taxableGbp).toBeCloseTo(0);
    expect(estimate.taxGbp).toBeCloseTo(0);
  });

  it("splits a gain across the basic and higher bands", () => {
    const estimate = estimateCgt({
      proceedsGbp: 10_000,
      pool: { tokens: 1, costGbp: 0 },
      tokensSold: 1,
      gainsAlreadyGbp: 0,
      taxableIncomeGbp: 37_000,
      rate: "basic",
    });
    expect(estimate.taxableGbp).toBeCloseTo(7_000);
    expect(estimate.basicSliceGbp).toBeCloseTo(700);
    expect(estimate.higherSliceGbp).toBeCloseTo(6_300);
    expect(estimate.rate).toBe("split");
    expect(estimate.taxGbp).toBeCloseTo(700 * 0.18 + 6_300 * 0.24);
  });

  it("warns on same-day buys and always mentions the 30-day rule", () => {
    expect(sameDayWarning([{ at: "2026-12-07T09:00:00.000Z" }], "2026-12-07T15:00:00.000Z")).toMatch(/Same-day/);
    expect(sameDayWarning([{ at: "2026-12-06T09:00:00.000Z" }], "2026-12-07T15:00:00.000Z")).toBeNull();
    expect(bedAndBreakfastWarning()).toMatch(/30 days/);
    expect(taxYearStartUtc(new Date("2026-12-07T00:00:00.000Z")).toISOString().slice(0, 10)).toBe("2026-04-06");
    expect(taxYearStartUtc(new Date("2026-04-01T00:00:00.000Z")).toISOString().slice(0, 10)).toBe("2025-04-06");
  });
});

describe("alerts and ladder", () => {
  it("fires price and liquidity rules and ignores missing numbers", () => {
    const rule = { aboveUsd: 2, belowUsd: 0.5, liquidityDropPct: 20, baselineReserveUsd: 10_000 };
    expect(evaluateAlert(rule, { priceUsd: null, reserveUsd: null })).toEqual([]);
    expect(evaluateAlert(rule, { priceUsd: 2, reserveUsd: 7_000 }).map((hit) => hit.kind)).toEqual(["above", "liquidity"]);
    expect(evaluateAlert(rule, { priceUsd: 0.4, reserveUsd: 9_000 }).map((hit) => hit.kind)).toEqual(["below"]);
    const draining = evaluateAlert(
      { liquidityDropPct: 15, baselineReserveUsd: 8_000 },
      { priceUsd: 0.01, reserveUsd: 8_000, lpRemovedPct: 23.8 },
    );
    expect(draining.map((hit) => hit.kind)).toEqual(["liquidity"]);
    expect(draining[0]?.detail).toMatch(/23\.8%/);
  });

  it("prices chunks back to back on one pool, not against a fresh pool each time", () => {
    expect(splitTokens(10, 3).reduce((a, b) => a + b, 0)).toBeCloseTo(10);
    const chunks = priceLadder(100, 4, 1, 5);
    expect(chunks).toHaveLength(4);
    expect(chunks[1]?.targetPriceUsd).toBeCloseTo(0.95);
    const compared = compareLadder({ priceUsd: 1, reserveUsd: 8_000, chunks });
    expect(compared.savedUsd).toBeCloseTo(0, 6);
    expect(compared.chunkOutUsd).toBeCloseTo(compared.singleOutUsd, 6);
    expect(compared.refillRepeatUsd).toBeGreaterThan(compared.chunkOutUsd);
    const rested = compareLadder({ priceUsd: 1, reserveUsd: 8_000, chunks, gapMinutes: 60 });
    expect(rested.chunkOutUsd).toBeGreaterThan(compared.chunkOutUsd);
    expect(rested.chunkOutUsd).toBeLessThan(compared.refillRepeatUsd);
    const curve = new ImpactCurve(paperQuotes(100, 1, 8_000), "paper-reserve");
    expect(curve.proceedsUsd(100)).toBeGreaterThan(0);
  });

  it("does not invent a dump reason", () => {
    const quiet = explainDump({
      priceChange1hPct: null,
      priceChange24hPct: 1,
      lpRemovedPct: 0,
      volumeH1Usd: 10,
      volumeH24Usd: 10_000,
      largestTradeUsd: null,
      reserveUsd: 50_000,
      holderSharePct: 10,
    });
    expect(quiet.headline).toMatch(/Nothing in the data/);
    const loud = explainDump({
      priceChange1hPct: -12,
      priceChange24hPct: -20,
      lpRemovedPct: 23.8,
      volumeH1Usd: 8_000,
      volumeH24Usd: 10_000,
      largestTradeUsd: 5_000,
      reserveUsd: 8_000,
      holderSharePct: 55,
    });
    expect(loud.reasons.length).toBeGreaterThanOrEqual(4);
    expect(loud.reasons[0]?.evidence).toMatch(/23\.8%/);
  });

  it("scores risk from the exit numbers and classifies dust", () => {
    expect(riskScore({ haircutBps: 100, reserveUsd: 1_000_000, lpRemovedPct: 0, holderFlagged: false }).label).toBe("calm");
    expect(riskScore({ haircutBps: 7_000, reserveUsd: 2_000, lpRemovedPct: 20, holderFlagged: true }).label).toBe("hot");
    expect(classifyAccount({ amountRaw: 0n, decimals: 6, priceUsd: 1, dataLength: 165, frozen: false }).kind).toBe("empty");
    expect(classifyAccount({ amountRaw: 1n, decimals: 6, priceUsd: 1, dataLength: 165, frozen: false }).kind).toBe("dust");
    expect(classifyAccount({ amountRaw: 1_000_000n, decimals: 6, priceUsd: 1, dataLength: 165, frozen: false }).kind).toBe("valued");
    expect(classifyAccount({ amountRaw: 0n, decimals: 6, priceUsd: null, dataLength: 200, frozen: false }).kind).toBe("skip");
    expect(classifyAccount({ amountRaw: 1n, decimals: 6, priceUsd: null, dataLength: 165, frozen: true }).kind).toBe("skip");
    const raw = new Uint8Array(165);
    raw[64] = 5;
    raw[108] = 2;
    expect(readTokenAccount(raw)).toEqual({ amountRaw: 5n, frozen: true, dataLength: 165 });
    expect(readTokenAccount(new Uint8Array(10))).toBeNull();
  });
});
