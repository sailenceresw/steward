import type { ImpactSource, Quote } from "./types";

export type CurvePoint = { tokens: number; outUsd: number; impactBps: number };

/**
 * Impact from a set of sell quotes. The smallest quote is the probe price.
 * Impact at a size is how far the average fill sits under that probe, and it
 * is not allowed to fall as size grows.
 */
export class ImpactCurve {
  readonly refPriceUsd: number;
  readonly points: CurvePoint[];
  readonly source: ImpactSource;

  constructor(quotes: Quote[], source: ImpactSource) {
    const valid = quotes
      .filter((q) => q.inTokens > 0 && q.outUsd > 0 && Number.isFinite(q.outUsd))
      .sort((a, b) => a.inTokens - b.inTokens);
    if (valid.length === 0) throw new Error("Impact curve needs a priced quote");
    const probe = valid[0]!;
    this.refPriceUsd = probe.outUsd / probe.inTokens;
    this.source = source;
    let running = 0;
    this.points = valid.map((q) => {
      const raw = 10_000 * (1 - q.outUsd / (q.inTokens * this.refPriceUsd));
      running = Math.max(running, raw, 0);
      return { tokens: q.inTokens, outUsd: q.outUsd, impactBps: running };
    });
  }

  get maxQuotedTokens(): number {
    return this.points[this.points.length - 1]!.tokens;
  }

  impactAt(tokens: number): number {
    if (tokens <= 0) return 0;
    const pts = [{ tokens: 0, impactBps: 0 }, ...this.points];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]!;
      const b = pts[i]!;
      if (tokens <= b.tokens) {
        if (b.tokens === a.tokens) return b.impactBps;
        return a.impactBps + ((tokens - a.tokens) / (b.tokens - a.tokens)) * (b.impactBps - a.impactBps);
      }
    }
    const a = pts[pts.length - 2]!;
    const b = pts[pts.length - 1]!;
    const slope = b.tokens === a.tokens ? 0 : (b.impactBps - a.impactBps) / (b.tokens - a.tokens);
    return Math.min(10_000, b.impactBps + slope * (tokens - b.tokens));
  }

  /** Largest sell whose impact stays at or under the cap. Stops at the largest quote. */
  maxTokensForImpact(capBps: number): number {
    const pts = [{ tokens: 0, impactBps: 0 }, ...this.points];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]!;
      const b = pts[i]!;
      if (b.impactBps > capBps) {
        if (b.impactBps === a.impactBps) return a.tokens;
        return a.tokens + ((capBps - a.impactBps) / (b.impactBps - a.impactBps)) * (b.tokens - a.tokens);
      }
    }
    return this.maxQuotedTokens;
  }

  proceedsUsd(tokens: number): number {
    return tokens * this.refPriceUsd * (1 - this.impactAt(tokens) / 10_000);
  }
}

/**
 * Constant-product estimate used when Jupiter cannot quote (it has no devnet).
 * Pool reserve USD counts both sides, so the token side is half the reserve.
 */
export function paperQuotes(positionTokens: number, priceUsd: number, reserveUsd: number): Quote[] {
  const reserveTokens = priceUsd > 0 ? reserveUsd / 2 / priceUsd : 0;
  const fractions = [0.01, 0.1, 0.25, 1];
  const seen = new Set<number>();
  const quotes: Quote[] = [];
  for (const fraction of fractions) {
    const tokens = positionTokens * fraction;
    if (!(tokens > 0) || seen.has(tokens)) continue;
    seen.add(tokens);
    const impact = reserveTokens > 0 ? tokens / (reserveTokens + tokens) : 1;
    quotes.push({ inTokens: tokens, outUsd: Math.max(0, tokens * priceUsd * (1 - impact)) });
  }
  return quotes.filter((q) => q.outUsd > 0);
}
