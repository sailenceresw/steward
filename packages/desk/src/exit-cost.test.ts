import { describe, expect, it } from "vitest";
import { exitCostTotal } from "./metrics";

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
