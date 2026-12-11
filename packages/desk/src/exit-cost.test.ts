import { describe, expect, it } from "vitest";
import { exitCostBreakdown, exitCostTotal } from "./metrics";

describe("exitCostTotal", () => {
  it("adds wallet says and cash out, and names the costliest token in dollars", () => {
    const total = exitCostTotal([
      { mint: "DEEP", quotedUsd: 600, realisableUsd: 590 },
      { mint: "THIN", quotedUsd: 400, realisableUsd: 30 },
    ]);
    expect(total.walletSaysUsd).toBe(1000);
    expect(total.cashOutUsd).toBe(620);
    expect(total.exitCostUsd).toBe(380);
    expect(total.exitCostBps).toBe(3800);
    expect(total.worstMint).toBe("THIN");
    expect(total.leftOut).toBe(0);
  });

  it("leaves a token with no exit value out of every sum instead of counting it as zero", () => {
    const total = exitCostTotal([
      { mint: "A", quotedUsd: 100, realisableUsd: 90 },
      { mint: "PRICE_ONLY", quotedUsd: 5000, realisableUsd: null },
    ]);
    expect(total.walletSaysUsd).toBe(100);
    expect(total.cashOutUsd).toBe(90);
    expect(total.leftOut).toBe(1);
    expect(total.worstMint).toBe("A");
  });

  it("has no percent and no worst token when nothing can be costed or nothing loses", () => {
    expect(exitCostTotal([])).toMatchObject({ walletSaysUsd: 0, exitCostBps: null, worstMint: null });
    expect(exitCostTotal([{ mint: "X", quotedUsd: 50, realisableUsd: null }])).toMatchObject({ exitCostBps: null, leftOut: 1 });
    expect(exitCostTotal([{ mint: "FLAT", quotedUsd: 50, realisableUsd: 50 }])).toMatchObject({ exitCostUsd: 0, exitCostBps: 0, worstMint: null });
  });
});

describe("exitCostBreakdown", () => {
  const rows = [
    { mint: "DEEP", quotedUsd: 600, realisableUsd: 590 },
    { mint: "TAXED", quotedUsd: 400, realisableUsd: 300, transferTaxUsd: 40 },
    { mint: "HELD", quotedUsd: 200, realisableUsd: 180, heldBy: ["LP pull"] },
    { mint: "NOPOOL", quotedUsd: 50, realisableUsd: null },
    { mint: "DUST", quotedUsd: 0, realisableUsd: null },
  ];

  it("splits the Exit cost into price impact and transfer tax that add back up to it", () => {
    const b = exitCostBreakdown(rows);
    expect(b.priceImpactUsd).toBe(10 + 60 + 20);
    expect(b.transferTaxUsd).toBe(40);
    expect(b.priceImpactUsd + b.transferTaxUsd).toBe(exitCostTotal(rows).exitCostUsd);
    expect(b.mints.impact).toEqual(["DEEP", "TAXED", "HELD"]);
    expect(b.mints.tax).toEqual(["TAXED"]);
  });

  it("counts a token with no route at what the wallet says, and skips a worthless one", () => {
    const b = exitCostBreakdown(rows);
    expect(b.noRouteUsd).toBe(50);
    expect(b.mints.noRoute).toEqual(["NOPOOL"]);
  });

  it("counts the cash out a guard is holding back", () => {
    const b = exitCostBreakdown(rows);
    expect(b.heldByGuardsUsd).toBe(180);
    expect(b.mints.guards).toEqual(["HELD"]);
  });

  it("is all zeros for an empty list or an older server without the new fields", () => {
    expect(exitCostBreakdown([])).toMatchObject({ priceImpactUsd: 0, transferTaxUsd: 0, noRouteUsd: 0, heldByGuardsUsd: 0 });
    expect(exitCostBreakdown([{ mint: "OLD", quotedUsd: 10, realisableUsd: 10 }]).mints.guards).toEqual([]);
  });
});
