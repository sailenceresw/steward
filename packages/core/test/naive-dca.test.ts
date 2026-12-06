import { describe, expect, it } from "vitest";
import { ImpactCurve, backtest, checkGrounding, naiveDcaNote, type Candle, type Quote } from "../src";

const q = (inTokens: number, outUsd: number): Quote => ({ inputMint: "M", outputMint: "USDC", inTokens, outUsd, jupiterImpactPct: null, router: "metis", feeBps: 0 });
// Reference price $1. 100 tokens lose 1%, 1000 tokens lose 10%.
const curve = new ImpactCurve([q(0.001, 0.001), q(100, 99), q(1000, 900)]);
const start = Date.UTC(2026, 10, 20) / 1000;
const mandate = { sellFraction: 1, deadlineHours: 72, maxImpactBps: 200, maxParticipationPct: 10 };
const AT = "2026-11-23T00:00:00.000Z";

/** Seven days of flat history at $1 and 10,000 volume an hour, then the window from `during`. */
function candles(during: (hour: number) => { price: number; volume: number }): Candle[] {
  const out: Candle[] = [];
  for (let t = start - 7 * 86400; t < start; t += 3600) out.push([t, 1, 1, 1, 1, 10_000]);
  for (let h = 0; h < 72; h++) {
    const { price, volume } = during(h);
    out.push([start + h * 3600, price, price, price, price, volume]);
  }
  return out;
}

function run(c: Candle[], positionTokens = 1000) {
  return backtest({ mint: "MINT", poolAddress: "P", positionTokens, startTs: start, mandate, candles: c, curveNow: curve, priceNowUsd: 1, liquidityNowUsd: 100_000, liquidityEvents: null });
}

const known = (n: { values: Array<{ id: string }> }) => new Set(n.values.map((v) => v.id));
const by = (r: ReturnType<typeof run>) => Object.fromEntries(r.strategies.map((s) => [s.name, s]));

describe("Naive DCA benchmark", () => {
  it("sells equal hourly slices to the deadline, whatever the volume", () => {
    const r = run(candles(() => ({ price: 1, volume: 0 })));
    expect(r.naiveReplay).toHaveLength(72);
    for (const h of r.naiveReplay) expect(h.soldTokens).toBeCloseTo(1000 / 72, 9);
    // 13.9 tokens move a $1 pool by 13.9 bps on this curve.
    const naive = by(r).naive_dca;
    expect(naive.totalUsd).toBeCloseTo(1000 * (1 - 1000 / 72 / 10_000), 3);
    expect(naive.unsoldTokens).toBe(0);
    // Steward sells nothing in hours with no volume; its unsold tokens are valued at the end price.
    expect(by(r).steward_plan.unsoldTokens).toBeCloseTo(1000, 6);
  });

  it("is listed with the other strategies and described in the method", () => {
    const r = run(candles(() => ({ price: 1, volume: 10_000 })));
    expect(r.strategies.map((s) => s.name)).toEqual(["sell_all_now", "steward_plan", "naive_dca", "hold"]);
    expect(r.method.some((m) => m.startsWith("Naive DCA splits the same amount into 72 equal hourly sales"))).toBe(true);
  });

  it("says Naive DCA wins when its small slices pay less impact, with every figure grounded", () => {
    const r = run(candles(() => ({ price: 1, volume: 10_000 })));
    expect(by(r).naive_dca.totalUsd).toBeGreaterThan(by(r).steward_plan.totalUsd);
    const n = naiveDcaNote(r, 10, AT, "MINT");
    expect(n.text).toMatch(/^Naive DCA ahead by \{\{v:[a-z0-9]+\}\}: its small hourly slices paid/);
    expect(checkGrounding(n.text, known(n))).toEqual({ ok: true });
  });

  it("says Steward wins when it held back in thin hours and the price then rose", () => {
    const r = run(candles((h) => ({ price: 1 + h / 71, volume: 0 })));
    expect(by(r).steward_plan.totalUsd).toBeGreaterThan(by(r).naive_dca.totalUsd);
    const n = naiveDcaNote(r, 10, AT, "MINT");
    expect(n.text).toMatch(/^Steward ahead by .*held back .* of the bag/);
    // Every slice went into an hour with no trading, which the volume-share cap refuses.
    expect(n.text).toContain("Naive DCA sold {{v:");
    const thin = n.values.find((v) => v.label === "Naive DCA slices over the volume share");
    expect(thin?.value).toBe(72);
    expect(checkGrounding(n.text, known(n))).toEqual({ ok: true });
  });

  it("does not hide a Naive DCA win when Steward held tokens that lost value", () => {
    const r = run(candles((h) => ({ price: 1 - h / 142, volume: 0 })));
    expect(by(r).naive_dca.totalUsd).toBeGreaterThan(by(r).steward_plan.totalUsd);
    const n = naiveDcaNote(r, 10, AT, "MINT");
    expect(n.text).toMatch(/^Naive DCA ahead by .*left .* of the bag unsold/);
    expect(checkGrounding(n.text, known(n))).toEqual({ ok: true });
  });

  it("calls a small gap close", () => {
    const r = run(candles(() => ({ price: 1, volume: 10_000 })), 10);
    const n = naiveDcaNote(r, 10, AT, "MINT");
    expect(n.text).toMatch(/^Close: the two land within/);
    expect(checkGrounding(n.text, known(n))).toEqual({ ok: true });
  });

  it("gives the same ids for the same result, and different ids per token", () => {
    const r = run(candles(() => ({ price: 1, volume: 10_000 })));
    expect(naiveDcaNote(r, 10, AT, "A").values.map((v) => v.id)).toEqual(naiveDcaNote(r, 10, AT, "A").values.map((v) => v.id));
    expect(naiveDcaNote(r, 10, AT, "A").values[0].id).not.toBe(naiveDcaNote(r, 10, AT, "B").values[0].id);
  });
});

describe("sell-all quote check", () => {
  it("says when selling everything at once is past the largest quote", () => {
    // The curve's largest quote is 1,000 tokens.
    expect(run(candles(() => ({ price: 1, volume: 10_000 })), 1000).sellAllQuoted).toBe(true);
    const big = run(candles(() => ({ price: 1, volume: 10_000 })), 20_000);
    expect(big.sellAllQuoted).toBe(false);
    // Extrapolated impact is capped, so the bound can reach a total loss.
    expect(big.strategies.find((s) => s.name === "sell_all_now")!.totalUsd).toBe(0);
  });
});
