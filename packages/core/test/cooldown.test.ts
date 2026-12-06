import { describe, expect, it } from "vitest";
import { LAUNCH_COOLDOWN_MINUTES, launchCooldown, triggerDecision } from "../src";

const graduatedAt = "2026-12-01T10:00:00.000Z";
const at = (minutes: number) => new Date(Date.parse(graduatedAt) + minutes * 60_000).toISOString();

describe("StonkFun launch cooldown", () => {
  it("holds a scheduled sale 19 minutes after graduation", () => {
    expect(LAUNCH_COOLDOWN_MINUTES).toBe(20);
    const r = launchCooldown({ graduatedAt, now: at(19), stopLossFired: false });
    expect(r.block).toBe(true);
    expect(r.detail).toBe("the pool graduated from the StonkFun bonding curve 19 minutes ago, under the 20 minute cooldown; scheduled sales wait until it has traded for 20 minutes");
  });

  it("lets it through 21 minutes after graduation", () => {
    expect(launchCooldown({ graduatedAt, now: at(21), stopLossFired: false })).toEqual({ block: false, detail: "pool graduated 21 minutes ago" });
  });

  it("lets a fired stop-loss through inside the cooldown", () => {
    const r = launchCooldown({ graduatedAt, now: at(5), stopLossFired: true });
    expect(r.block).toBe(false);
    expect(r.detail).toContain("a stop-loss fired, so the sale goes ahead");
  });

  it("does nothing for tokens with no StonkFun graduation", () => {
    expect(launchCooldown({ graduatedAt: null, now: at(1), stopLossFired: false }).block).toBe(false);
  });

  it("names which trigger fired, so price and trailing stops count as stop-losses", () => {
    const o = { marketPriceUsd: 0.5, probePriceUsd: 0.5, peakUsd: 1, holderFlagged: null, holderDeltaPp: null };
    expect(triggerDecision({ priceBelowUsd: 0.6, watchHours: 6 }, o).kind).toBe("stop");
    expect(triggerDecision({ trailingPct: 20, watchHours: 6 }, o).kind).toBe("trailing");
    expect(triggerDecision({ priceAboveUsd: 0.4, watchHours: 6 }, o).kind).toBe("take_profit");
    expect(triggerDecision({ priceBelowUsd: 0.1, watchHours: 6 }, o).kind).toBeUndefined();
  });
});
