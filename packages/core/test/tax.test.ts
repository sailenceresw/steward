import { describe, expect, it } from "vitest";
import { makeSource, sourced } from "../src/provenance";
import { buildHoldingReport, type HoldingInputs } from "../src/report";
import { applyTransferFee, quoteShowsTax, transferFeeTokens } from "../src/tax";
import type { Quote } from "../src/types";

const q = (inTokens: number, outUsd: number): Quote => ({ inputMint: "M", outputMint: "U", inTokens, outUsd, jupiterImpactPct: null, router: "r", feeBps: 0 });

describe("transfer fee maths", () => {
  it("takes bps of each transfer, up to the mint's cap", () => {
    expect(transferFeeTokens(1000, { bps: 300, maxFeeTokens: null })).toBe(30);
    expect(transferFeeTokens(1000, { bps: 300, maxFeeTokens: 12 })).toBe(12);
    expect(transferFeeTokens(0, { bps: 300, maxFeeTokens: null })).toBe(0);
  });

  it("reads whether the router priced the tax in from the smallest quote", () => {
    const fee = { bps: 300, maxFeeTokens: null };
    // Pool price $1. The small quote pays 96.8c: a 3.2% gap, so the 3% tax is in the quote.
    expect(quoteShowsTax([q(10_000, 9_000), q(100, 96.8)], 1, fee)).toBe(true);
    // The small quote pays 99.6c: only a DEX fee, the tax is missing.
    expect(quoteShowsTax([q(100, 99.6), q(10_000, 9_500)], 1, fee)).toBe(false);
    expect(quoteShowsTax([], 1, fee)).toBeNull();
  });

  it("subtracts the tax once when the quote lacks it and leaves the quote alone when it has it", () => {
    const fee = { bps: 300, maxFeeTokens: null };
    expect(applyTransferFee(900, 1000, fee, false)).toEqual({ taxUsd: 27, realisableUsd: 873, method: "subtracted" });
    expect(applyTransferFee(900, 1000, fee, true)).toEqual({ taxUsd: 27, realisableUsd: 900, method: "already_in_quote" });
    expect(applyTransferFee(900, 1000, null, null)).toEqual({ taxUsd: 0, realisableUsd: 900, method: "no_tax" });
  });
});

describe("exit report with a taxed token", () => {
  const at = "2026-12-03T00:00:00.000Z";
  const cg = makeSource("coingecko", "/t", {}, at);
  const jup = makeSource("jupiter", "/swap/v2/order", {}, at);
  const base = (fee: HoldingInputs["transferFee"], quotes: Quote[]): HoldingInputs => ({
    mint: "M",
    symbol: "ZCAT",
    name: "Cat",
    decimals: 6,
    coingeckoCoinId: null,
    poolAddress: "P",
    balanceTokens: sourced(1000, cg, "b"),
    priceUsd: sourced(1, cg, "p"),
    markedUsd: sourced(1000, cg, "m"),
    quotes: quotes.map((x, i) => sourced(x, jup, `q${i}`)),
    ohlcvHourly: null,
    mainPoolH24VolumeUsd: null,
    allPoolsH24VolumeUsd: null,
    allPoolsH1VolumeUsd: null,
    reserveUsd: null,
    holders: null,
    holderNetChange: null,
    excludeAddresses: [],
    security: { mintAuthority: null, freezeAuthority: null, honeypot: null, verified: null, gtScore: null },
    pnl: null,
    transferFee: fee,
    errors: [],
  });
  const params = { maxImpactBps: 200, maxParticipationPct: 10, holderThresholdPp: 2 };
  const fee = sourced({ bps: 300, maxFeeTokens: null }, makeSource("solana", "getAccountInfo", { mint: "M" }, at), "extensions.transferFeeConfig");

  it("takes the tax off realisable value, flags it and cites the mint", () => {
    const h = buildHoldingReport(base(fee, [q(10, 9.97), q(1000, 950)]), params, at);
    expect(h.values.realisable.value).toBeCloseTo(950 - 28.5);
    expect(h.values.transferTax?.value).toBeCloseTo(28.5);
    expect(h.values.realisable.label).toBe("Realisable value, after transfer tax");
    expect(h.flags.find((f) => f.code === "transfer_tax")?.text).toBe("The token takes a 3% transfer tax from every sale, taken off realisable value");
    expect(h.evidence.some((e) => e.source.endpoint === "getAccountInfo")).toBe(true);
  });

  it("does not take the tax twice when Jupiter's quote already shows it", () => {
    const h = buildHoldingReport(base(fee, [q(10, 9.68), q(1000, 950)]), params, at);
    expect(h.values.realisable.value).toBeCloseTo(950);
    expect(h.flags.find((f) => f.code === "transfer_tax")?.text).toContain("already prices it in");
  });

  it("changes nothing for a token with no tax", () => {
    const h = buildHoldingReport(base(null, [q(10, 9.97), q(1000, 950)]), params, at);
    expect(h.values.realisable.value).toBeCloseTo(950);
    expect(h.values.transferTax).toBeNull();
    expect(h.flags.some((f) => f.code === "transfer_tax")).toBe(false);
  });
  it("records the tax model on the holding for plans to use", () => {
    const h = buildHoldingReport(base(fee, [q(10, 9.97), q(1000, 950)]), params, at);
    expect(h.tax).toEqual({ bps: 300, maxFeeTokens: null, inQuote: false });
    expect(buildHoldingReport(base(null, [q(10, 9.97), q(1000, 950)]), params, at).tax).toBeNull();
  });
});

describe("tax in plans and fills", () => {
  it("gives the effective rate per sale, lower when the cap binds", async () => {
    const { effectiveTaxBps, quoteNetFactor } = await import("../src/tax");
    expect(effectiveTaxBps(1000, { bps: 300, maxFeeTokens: null })).toBe(300);
    expect(effectiveTaxBps(1000, { bps: 300, maxFeeTokens: 10 })).toBe(100);
    expect(effectiveTaxBps(1000, null)).toBe(0);
    expect(quoteNetFactor(1000, { bps: 300, maxFeeTokens: null, inQuote: false })).toBeCloseTo(0.97);
    expect(quoteNetFactor(1000, { bps: 300, maxFeeTokens: null, inQuote: true })).toBe(1);
  });

  it("separates the tax from execution when scoring a fill against the pool", async () => {
    const { fillBenchmarkBps } = await import("../src/fill");
    const trades = [{ ts: 0, side: "buy", tokenPriceUsd: 1, volumeUsd: 100, txHash: "t" }] as any;
    // Sold 100 tokens for $96.50 while the pool traded at $1: 350 bps worse, of which 300 is the 3% tax.
    const b = fillBenchmarkBps({ tokensSold: 100, usdReceived: 96.5 }, trades, 300)!;
    expect(b.bps).toBeCloseTo(-350);
    expect(b.taxBps).toBe(300);
    expect(b.exTaxBps).toBeCloseTo((0.965 / 0.97 - 1) * 10_000);
    expect(fillBenchmarkBps({ tokensSold: 100, usdReceived: 96.5 }, trades)!.exTaxBps).toBeCloseTo(-350);
  });

});
