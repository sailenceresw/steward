import { describe, expect, it } from "vitest";
import { describeTrigger, devSales, trailLevel, trailPeak, triggerDecision, validateMandate, type Mandate } from "../src";

const base: Mandate = { tokenMint: "9nXDunV8eNvYSVys7JSBkm2hz9Q79Q3EYeko19srVeMC", sellFraction: 1, deadlineHours: 6, maxImpactBps: 200, maxParticipationPct: 10, mode: "paper" };
const obs = { marketPriceUsd: 0.9, probePriceUsd: 0.95, holderFlagged: false, holderDeltaPp: -0.5 };

describe("exit triggers", () => {
  it("fires on price only when both the pool price and the Jupiter quote are under the level", () => {
    const t = { priceBelowUsd: 1, watchHours: 24 };
    expect(triggerDecision(t, obs).fire).toBe(true);
    expect(triggerDecision(t, { ...obs, probePriceUsd: 1.01 }).fire).toBe(false);
    expect(triggerDecision(t, { ...obs, probePriceUsd: null }).fire).toBe(false);
    expect(triggerDecision(t, { ...obs, marketPriceUsd: null }).reason).toContain("could not be read");
  });

  it("fires on the holder alarm, and never on an unknown holder check", () => {
    const t = { onHolderAlarm: true, watchHours: 24 };
    expect(triggerDecision(t, { ...obs, holderFlagged: true, holderDeltaPp: -3.2 })).toEqual({ fire: true, kind: "holders", reason: "top holders cut their share by 3.20 pp in seven days" });
    expect(triggerDecision(t, { ...obs, holderFlagged: null }).fire).toBe(false);
  });

  it("rejects empty triggers, bad watch windows and a floor above the trigger", () => {
    expect(validateMandate({ ...base, trigger: { watchHours: 24 } }).ok).toBe(false);
    expect(validateMandate({ ...base, trigger: { priceBelowUsd: 1, watchHours: 0 } }).ok).toBe(false);
    expect(validateMandate({ ...base, minPriceUsd: 1.2, trigger: { priceBelowUsd: 1, watchHours: 24 } }).ok).toBe(false);
    expect(validateMandate({ ...base, minPriceUsd: 0.5, trigger: { priceBelowUsd: 1, onHolderAlarm: true, watchHours: 24 } }).ok).toBe(true);
  });
});

describe("take profit and trailing stop", () => {
  it("takes profit only when both prices are above the level, and acts as one-cancels-other with a stop", () => {
    const t = { priceAboveUsd: 2, priceBelowUsd: 0.8, watchHours: 24 };
    expect(triggerDecision(t, { ...obs, marketPriceUsd: 2.1, probePriceUsd: 2.05 }).reason).toContain("take-profit level of $2");
    expect(triggerDecision(t, { ...obs, marketPriceUsd: 2.1, probePriceUsd: 1.99 }).fire).toBe(false);
    expect(triggerDecision(t, { ...obs, marketPriceUsd: 0.7, probePriceUsd: 0.75 }).reason).toContain("fell under $0.8");
    expect(triggerDecision(t, obs)).toMatchObject({ fire: false });
  });

  it("fires a trailing stop at the set distance under the high, and never without a known high", () => {
    const t = { trailingPct: 20, watchHours: 24 };
    expect(triggerDecision(t, { ...obs, marketPriceUsd: 0.8, probePriceUsd: 0.79, peakUsd: 1 }).fire).toBe(true);
    expect(triggerDecision(t, { ...obs, marketPriceUsd: 0.81, probePriceUsd: 0.79, peakUsd: 1 }).fire).toBe(false);
    expect(triggerDecision(t, { ...obs, marketPriceUsd: 0.1, probePriceUsd: 0.1, peakUsd: null })).toMatchObject({ fire: false });
  });

  it("keeps the trailing high from closes, the arming price and the current price, ignoring bad values", () => {
    expect(trailPeak(null, 1, [1.2, 1.5, 0, NaN], 1.1)).toBe(1.5);
    expect(trailPeak(1.8, 1, [1.2], 1.1)).toBe(1.8);
    expect(trailPeak(null, null, [], null)).toBe(null);
    expect(trailLevel(2, 25)).toBe(1.5);
  });

  it("validates take-profit and trailing levels", () => {
    expect(validateMandate({ ...base, trigger: { priceAboveUsd: 2, watchHours: 24 } }).ok).toBe(true);
    expect(validateMandate({ ...base, trigger: { trailingPct: 15, watchHours: 24 } }).ok).toBe(true);
    expect(validateMandate({ ...base, trigger: { trailingPct: 0.5, watchHours: 24 } }).ok).toBe(false);
    expect(validateMandate({ ...base, trigger: { priceAboveUsd: 1, priceBelowUsd: 1.5, watchHours: 24 } }).ok).toBe(false);
    expect(validateMandate({ ...base, minPriceUsd: 2.5, trigger: { priceAboveUsd: 2, watchHours: 24 } }).ok).toBe(false);
    expect(describeTrigger({ priceAboveUsd: 2, priceBelowUsd: 0.8, trailingPct: 10, watchHours: 24 })).toBe(
      "when the price rises above $2 or the price falls under $0.8 or the price falls 10% from its high",
    );
  });
});

describe("creator wallet trigger", () => {
  const dev = "6RKsroTt2NgJvyUyhUcKqANrpHwDw6eE52X9TMBsQ7WC";
  const trade = (o: Partial<import("../src").WalletTrade>): import("../src").WalletTrade => ({
    ts: 100, txHash: "TX", pool: "P", dex: "raydium", fromMint: "MINT", toMint: "USDC", fromAmount: 1000, toAmount: 50, priceFromUsd: 0.05, priceToUsd: 1, volumeUsd: 50, ...o,
  });

  it("counts only the creator's sells of this token, newest transaction first", () => {
    const s = devSales([trade({ txHash: "OLD", ts: 1 }), trade({ txHash: "NEW", ts: 9, volumeUsd: 70 }), trade({ txHash: "BUY", fromMint: "USDC", toMint: "MINT" }), trade({ txHash: "OTHER", fromMint: "X" })], "MINT", dev);
    expect(s).toEqual({ wallet: dev, usd: 120, tokens: 2000, trades: 2, lastTx: "NEW" });
  });

  it("fires once the creator sold past the line, and never when the wallet could not be checked", () => {
    const t = { onDevSell: true, watchHours: 24 };
    const base = { ...obs, marketPriceUsd: null, probePriceUsd: null };
    expect(triggerDecision(t, { ...base, devSale: { wallet: dev, usd: 120, tokens: 2000, trades: 2, lastTx: "NEWTXHASH123" } })).toEqual({
      fire: true,
      kind: "dev",
      reason: "the creator wallet 6RKs…Q7WC sold $120.00 of it in 2 swaps since the run was armed, latest NEWTXHAS…",
    });
    expect(triggerDecision(t, { ...base, devSale: { wallet: dev, usd: 40, tokens: 10, trades: 1, lastTx: "T" } }).fire).toBe(false);
    expect(triggerDecision(t, { ...base, devSale: null }).reason).toBe("the creator wallet could not be checked");
    expect(validateMandate({ ...base0(), trigger: t }).ok).toBe(true);
    expect(describeTrigger(t)).toBe("when the token's creator sells");
  });
});

function base0(): Mandate {
  return { tokenMint: "9nXDunV8eNvYSVys7JSBkm2hz9Q79Q3EYeko19srVeMC", sellFraction: 1, deadlineHours: 6, maxImpactBps: 200, maxParticipationPct: 10, mode: "paper" };
}
