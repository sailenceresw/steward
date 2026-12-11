import { describe, expect, it } from "vitest";
import { planReceipt } from "./receipt";

const row = { balanceTokens: 1000, priceUsd: 2, quotedUsd: 2000, realisableUsd: 1700 };

describe("planReceipt", () => {
  it("puts the one-swap Exit cost next to the plan's, at the same pool price", () => {
    const r = planReceipt(row, [
      { at: "2026-12-11T09:00:00.000Z", sizeTokens: 400, expectedOutUsd: 792 },
      { at: "2026-12-11T12:00:00.000Z", sizeTokens: 600, expectedOutUsd: 1182 },
    ]);
    expect(r.oneSwap.costUsd).toBe(300);
    expect(r.oneSwap.costBps).toBe(1500);
    expect(r.plan?.valueUsd).toBe(2000);
    expect(r.plan?.costUsd).toBe(26);
    expect(r.plan?.costBps).toBeCloseTo(130);
    expect(r.tranches).toBe(2);
    expect(r.coverPct).toBe(100);
    expect(r.spanHours).toBe(3);
    expect(r.lastAt).toBe("2026-12-11T12:00:00.000Z");
  });

  it("says how much of the bag a partial plan sells", () => {
    const r = planReceipt(row, [{ at: "2026-12-11T09:00:00.000Z", sizeTokens: 250, expectedOutUsd: 500 }]);
    expect(r.coverPct).toBe(25);
    expect(r.spanHours).toBe(0);
    expect(r.plan?.costUsd).toBe(0);
  });

  it("has no plan figures when nothing fits, and no one-swap cost without a quote", () => {
    const r = planReceipt({ ...row, realisableUsd: null }, []);
    expect(r.plan).toBeNull();
    expect(r.oneSwap.costUsd).toBeNull();
    expect(r.oneSwap.costBps).toBeNull();
    expect(r.tranches).toBe(0);
  });
});
