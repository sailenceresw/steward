import type { Quote } from "./types";

export type CurvePoint = { tokens: number; outUsd: number; impactBps: number };

/**
 * Price impact as a function of sell size, built from live Jupiter quotes.
 * The smallest quote (the probe) sets the reference price; impact at size s is
 * the shortfall of the average fill price against that reference. Fees that are
 * charged as a flat rate appear in both and cancel out.
 */
export class ImpactCurve {
  readonly refPriceUsd: number;
  readonly points: CurvePoint[];

  constructor(quotes: Quote[]) {
    const valid = quotes
      .filter((q) => q.inTokens > 0 && q.outUsd > 0 && Number.isFinite(q.outUsd))
      .sort((a, b) => a.inTokens - b.inTokens);
    if (valid.length === 0) throw new Error("ImpactCurve needs at least one priced quote");
    const probe = valid[0];
    this.refPriceUsd = probe.outUsd / probe.inTokens;
    let running = 0;
    this.points = valid.map((q) => {
      const raw = 10_000 * (1 - q.outUsd / (q.inTokens * this.refPriceUsd));
      // Quotes are noisy; impact should not fall as size grows.
      running = Math.max(running, raw, 0);
      return { tokens: q.inTokens, outUsd: q.outUsd, impactBps: running };
    });
  }

  get maxQuotedTokens(): number {
    return this.points[this.points.length - 1].tokens;
  }

  /** Impact in bps for a sell of `tokens`, linear between quoted sizes, extrapolated past the largest. */
  impactAt(tokens: number): number {
    if (tokens <= 0) return 0;
    const pts: Array<{ tokens: number; impactBps: number }> = [{ tokens: 0, impactBps: 0 }, ...this.points];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      if (tokens <= b.tokens) {
        if (b.tokens === a.tokens) return b.impactBps;
        return a.impactBps + ((tokens - a.tokens) / (b.tokens - a.tokens)) * (b.impactBps - a.impactBps);
      }
    }
    const a = pts[pts.length - 2];
    const b = pts[pts.length - 1];
    const slope = b.tokens === a.tokens ? 0 : (b.impactBps - a.impactBps) / (b.tokens - a.tokens);
    return Math.min(10_000, b.impactBps + slope * (tokens - b.tokens));
  }

  /** Largest sell size whose impact stays at or under `capBps`. Never goes past the largest quoted size. */
  maxTokensForImpact(capBps: number): number {
    const pts: Array<{ tokens: number; impactBps: number }> = [{ tokens: 0, impactBps: 0 }, ...this.points];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      if (b.impactBps > capBps) {
        if (b.impactBps === a.impactBps) return a.tokens;
        return a.tokens + ((capBps - a.impactBps) / (b.impactBps - a.impactBps)) * (b.tokens - a.tokens);
      }
    }
    return this.maxQuotedTokens;
  }

  /** Expected USD received for a sell of `tokens`. */
  proceedsUsd(tokens: number): number {
    return tokens * this.refPriceUsd * (1 - this.impactAt(tokens) / 10_000);
  }
}
