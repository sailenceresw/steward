import type { ImpactCurve } from "./impact";
import { volumeProfile } from "./metrics";
import { planExit, type ImpactModel } from "./planner";
import { derive } from "./provenance";
import type { Candle, LiquidityEvent, Mandate, Sourced, Unit } from "./types";

export type BacktestInput = {
  mint: string;
  poolAddress: string;
  positionTokens: number;
  /** Start of the simulated exit, unix seconds. */
  startTs: number;
  mandate: Pick<Mandate, "sellFraction" | "deadlineHours" | "maxImpactBps" | "maxParticipationPct">;
  /** Hourly candles, ascending, from at least 7 days before start to the deadline. */
  candles: Candle[];
  curveNow: ImpactCurve;
  priceNowUsd: number;
  liquidityNowUsd: number;
  liquidityEvents: LiquidityEvent[] | null;
  /** Optional volume-weighted price per hour (unix seconds of the hour) from historical pool trades. */
  vwapByHour?: Record<number, number>;
};

export type StrategyResult = {
  name: "sell_all_now" | "steward_plan" | "naive_dca" | "hold";
  proceedsUsd: number;
  unsoldTokens: number;
  unsoldValueUsd: number;
  totalUsd: number;
  vsSellAllBps: number;
};

export type BacktestResult = {
  estimate: true;
  method: string[];
  startPriceUsd: number;
  endPriceUsd: number;
  depthSource: "liquidity_events" | "constant";
  /**
   * False when selling everything at once is larger than the largest Jupiter quote. Its impact is then
   * extrapolated from that quote and capped at 100%, so the sell-all figure is a bound, not a quote.
   */
  sellAllQuoted: boolean;
  strategies: StrategyResult[];
  replay: Array<{ at: string; plannedTokens: number; soldTokens: number; priceUsd: number; impactBps: number; proceedsUsd: number; hourVolumeUsd: number }>;
  /** Naive DCA, hour by hour: one equal slice every hour from the start to the deadline. */
  naiveReplay: Array<{ at: string; soldTokens: number; priceUsd: number; impactBps: number; proceedsUsd: number; hourVolumeUsd: number }>;
};

const HOUR = 3600;

function typical(c: Candle): number {
  return (c[2] + c[3] + c[4]) / 3;
}

export function backtest(input: BacktestInput): BacktestResult {
  const { candles, curveNow, priceNowUsd, liquidityNowUsd, mandate } = input;
  const endTs = input.startTs + mandate.deadlineHours * HOUR;
  const before = candles.filter((c) => c[0] < input.startTs && c[0] >= input.startTs - 7 * 24 * HOUR);
  const during = candles.filter((c) => c[0] >= input.startTs && c[0] < endTs);
  const startCandle = during[0] ?? before[before.length - 1];
  if (!startCandle) throw new Error("not enough price history for this backtest window");
  const startPrice = startCandle[1];
  const endCandle = during[during.length - 1] ?? startCandle;
  const endPrice = endCandle[4];
  const candleAt = new Map(candles.map((c) => [c[0], c]));

  const useEvents = !!input.liquidityEvents && input.liquidityEvents.length > 0;
  const depthFactor = (ts: number): number => {
    if (!useEvents || !(liquidityNowUsd > 0)) return 1;
    let l = liquidityNowUsd;
    for (const e of input.liquidityEvents!) if (e.ts > ts) l -= e.kind === "add" ? e.volumeUsd : -e.volumeUsd;
    l = Math.min(Math.max(l, liquidityNowUsd * 0.05), liquidityNowUsd * 20);
    return liquidityNowUsd / l;
  };
  // Impact at time ts for a sell of `tokens` at price p: same USD size scaled by how much thinner the pool was.
  const impactAt = (tokens: number, p: number, ts: number) =>
    curveNow.impactAt(((tokens * p) / priceNowUsd) * depthFactor(ts));
  const modelAt = (p: number, ts: number): ImpactModel => ({
    impactAt: (tokens) => impactAt(tokens, p, ts),
    maxTokensForImpact: (cap) => (curveNow.maxTokensForImpact(cap) * priceNowUsd) / (p * depthFactor(ts)),
  });

  const P = input.positionTokens * mandate.sellFraction;
  const keep = input.positionTokens - P;

  // 1. Sell everything at the start.
  const sellAllImpact = impactAt(P, startPrice, input.startTs);
  const sellAllQuoted = ((P * startPrice) / priceNowUsd) * depthFactor(input.startTs) <= curveNow.maxQuotedTokens;
  const sellAll = P * startPrice * (1 - sellAllImpact / 10_000);

  // 2. Hold to the deadline.
  const hold = P * endPrice;

  // 3. Steward plan from data available at the start, replayed against what actually traded.
  const profile = volumeProfile(before);
  const plan = planExit({
    mandate: { ...mandate, tokenMint: input.mint, mode: "paper" },
    positionTokens: input.positionTokens,
    priceUsd: startPrice,
    impact: modelAt(startPrice, input.startTs),
    profile,
    now: new Date(input.startTs * 1000).toISOString(),
    poolAddress: input.poolAddress,
  });
  // Walk every hour to the deadline, like the hourly runner: a planned tranche sells what the
  // hour's real volume allows, and anything left over is retried in the following hours.
  const plannedAt = new Map(plan.tranches.map((t) => [Math.floor(Date.parse(t.at) / 1000), t.sizeTokens]));
  const firstTs = plan.tranches.length ? Math.floor(Date.parse(plan.tranches[0].at) / 1000) : endTs;
  let carry = 0;
  let sold = 0;
  let proceeds = 0;
  const replay: BacktestResult["replay"] = [];
  for (let ts = firstTs; ts < endTs; ts += HOUR) {
    const planned = plannedAt.get(ts) ?? 0;
    const want = planned + carry;
    if (want <= 0) continue;
    const c = candleAt.get(ts);
    const price = input.vwapByHour?.[ts] ?? (c ? typical(c) : startPrice);
    const vol = c ? c[5] : 0;
    const partCap = price > 0 ? ((mandate.maxParticipationPct / 100) * vol) / price : 0;
    const impactCap = modelAt(price, ts).maxTokensForImpact(mandate.maxImpactBps);
    const size = Math.max(0, Math.min(want, partCap, impactCap, P - sold));
    carry = want - size;
    const imp = impactAt(size, price, ts);
    const got = size * price * (1 - imp / 10_000);
    sold += size;
    proceeds += got;
    replay.push({ at: new Date(ts * 1000).toISOString(), plannedTokens: planned, soldTokens: size, priceUsd: price, impactBps: imp, proceedsUsd: got, hourVolumeUsd: vol });
  }
  const unsold = P - sold;

  // 4. Naive DCA: equal slices every hour from the start to the deadline. Each slice sells whatever
  // the hour's volume, the pool depth or the impact, priced the same way as the Steward replay.
  const slices = Math.max(1, Math.round(mandate.deadlineHours));
  const slice = P / slices;
  let naiveProceeds = 0;
  const naiveReplay: BacktestResult["naiveReplay"] = [];
  for (let i = 0; i < slices; i++) {
    const ts = input.startTs + i * HOUR;
    const c = candleAt.get(ts);
    const price = input.vwapByHour?.[ts] ?? (c ? typical(c) : startPrice);
    const imp = impactAt(slice, price, ts);
    const got = slice * price * (1 - imp / 10_000);
    naiveProceeds += got;
    naiveReplay.push({ at: new Date(ts * 1000).toISOString(), soldTokens: slice, priceUsd: price, impactBps: imp, proceedsUsd: got, hourVolumeUsd: c ? c[5] : 0 });
  }

  const mk = (name: StrategyResult["name"], proceedsUsd: number, unsoldTokens: number): StrategyResult => {
    const unsoldValueUsd = unsoldTokens * endPrice;
    const totalUsd = proceedsUsd + unsoldValueUsd;
    return { name, proceedsUsd, unsoldTokens, unsoldValueUsd, totalUsd, vsSellAllBps: sellAll > 0 ? (totalUsd / sellAll - 1) * 10_000 : 0 };
  };

  return {
    estimate: true,
    method: [
      `Start price is the open of the first hourly candle at the start time; end price is the close of the last candle before the deadline.`,
      `Price impact uses today's live Jupiter quote curve, scaled to the same USD size at the historical price.`,
      useEvents
        ? `Pool depth at each hour is rebuilt from Coingecko liquidity events (adds and removes after that hour are undone), and impact is scaled by how much thinner or deeper the pool was.`
        : `No liquidity events were available for this pool, so pool depth is assumed constant. Treat impact figures as rough.`,
      `The Steward plan is built only from the seven days of volume before the start, then replayed hour by hour against the volume that actually traded; whatever an hour could not take under the caps is retried in the following hours, as the live runner does.`,
      `Tranche prices use the volume-weighted price of historical pool trades in that hour when available, otherwise the hour's typical price (high + low + close) / 3.`,
      `Naive DCA splits the same amount into ${slices} equal hourly sales from the start to the deadline and sells each one whatever the hour's volume, the pool depth or the impact. Its sales are priced the same way as the Steward plan's.`,
      `Impact comes from the quote curve and the pool depth only. A sale that is a large share of a quiet hour's trading is not charged anything extra for that, which flatters Naive DCA in thin hours.`,
      `Tokens left unsold at the deadline are valued at the end price, not at a realisable price.`,
      keep > 0 ? `Only the share named in the mandate is simulated; the rest of the position is ignored.` : `The whole position is simulated.`,
    ],
    startPriceUsd: startPrice,
    endPriceUsd: endPrice,
    depthSource: useEvents ? "liquidity_events" : "constant",
    sellAllQuoted,
    strategies: [mk("sell_all_now", sellAll, 0), mk("steward_plan", proceeds, unsold), mk("naive_dca", naiveProceeds, 0), mk("hold", 0, P)].map((s) =>
      s.name === "hold" ? { ...s, proceedsUsd: 0, unsoldTokens: P, unsoldValueUsd: hold, totalUsd: hold, vsSellAllBps: sellAll > 0 ? (hold / sellAll - 1) * 10_000 : 0 } : s,
    ),
    replay,
    naiveReplay,
  };
}

export type GroundedNote = { text: string; values: Sourced<unknown>[] };

/** Within this share of each other, the Steward plan and Naive DCA count as landing close. */
export const NAIVE_CLOSE_PCT = 1;

/**
 * One plain sentence or two on why the Steward plan beat Naive DCA in a backtest, or did not.
 * Every figure is a {{v:id}} reference to a value derived from the backtest result, so the note
 * passes the grounding check. `at` is the time the result was made; `key` keeps ids apart per token.
 */
export function naiveDcaNote(r: BacktestResult, maxParticipationPct: number, at: string, key: string): GroundedNote {
  const by = Object.fromEntries(r.strategies.map((s) => [s.name, s])) as Record<StrategyResult["name"], StrategyResult>;
  const plan = by.steward_plan;
  const naive = by.naive_dca;
  const bag = by.hold.unsoldTokens;
  const values: Sourced<unknown>[] = [];
  const v = (fn: string, value: number, unit: Unit, label: string) => {
    // Counts and the cap are exact; the backtest's money, price and impact figures are estimates.
    const s = derive(`backtest.${fn}`, value, [], at, { unit, label, key, estimate: unit !== "count" && fn !== "maxParticipation" });
    values.push(s);
    return `{{v:${s.id}}}`;
  };
  const weighted = (rows: Array<{ soldTokens: number; priceUsd: number; impactBps: number }>) => {
    const usd = rows.reduce((a, x) => a + x.soldTokens * x.priceUsd, 0);
    return usd > 0 ? rows.reduce((a, x) => a + x.soldTokens * x.priceUsd * x.impactBps, 0) / usd : 0;
  };
  const sold = r.replay.filter((x) => x.soldTokens > 0);
  const naiveTokens = r.naiveReplay.reduce((a, x) => a + x.soldTokens, 0);
  const naiveAvgPrice = naiveTokens > 0 ? naive.proceedsUsd / naiveTokens : 0;
  const thin = r.naiveReplay.filter((x) => x.soldTokens * x.priceUsd > (maxParticipationPct / 100) * x.hourVolumeUsd).length;
  const unsoldShare = bag > 0 ? (100 * plan.unsoldTokens) / bag : 0;
  const gapPct = naive.totalUsd > 0 ? (plan.totalUsd / naive.totalUsd - 1) * 100 : 0;

  const thinLine =
    thin > 0
      ? ` Naive DCA sold ${v("naiveThinHours", thin, "count", "Naive DCA slices over the volume share")} of its ${v("naiveSlices", r.naiveReplay.length, "count", "Naive DCA slices")} slices into hours where the slice was more than ${v("maxParticipation", maxParticipationPct, "pct", "Volume share cap")} of trading, which Steward's volume-share cap refuses; the backtest does not charge extra for that.`
      : "";

  if (Math.abs(gapPct) < NAIVE_CLOSE_PCT) {
    return {
      text: `Close: the two land within ${v("vsNaiveGap", Math.abs(gapPct), "pct", "Gap between Steward plan and Naive DCA")} of each other. Steward sold in ${v("planTranches", sold.length, "count", "Steward tranches that sold")} tranches at ${v("planImpact", weighted(sold), "bps", "Steward average impact")} average impact, Naive DCA at ${v("naiveImpact", weighted(r.naiveReplay), "bps", "Naive DCA average impact")}.${thinLine}`,
      values,
    };
  }
  const gap = v("vsNaiveGap", Math.abs(gapPct), "pct", "Gap between Steward plan and Naive DCA");
  if (gapPct > 0) {
    // Steward ahead: either tokens it held back ended above Naive DCA's average price, or it paid less impact.
    const held = unsoldShare >= 1 && r.endPriceUsd > naiveAvgPrice;
    const text = held
      ? `Steward ahead by ${gap}: its caps held back ${v("planUnsoldShare", unsoldShare, "pct", "Share of the bag Steward left unsold")} of the bag, and the end price ${v("endPrice", r.endPriceUsd, "price", "End price")} was above Naive DCA's average sale price ${v("naiveAvgPrice", naiveAvgPrice, "price", "Naive DCA average sale price")}.${thinLine}`
      : `Steward ahead by ${gap}: it paid ${v("planImpact", weighted(sold), "bps", "Steward average impact")} average impact against ${v("naiveImpact", weighted(r.naiveReplay), "bps", "Naive DCA average impact")} for Naive DCA${r.depthSource === "liquidity_events" ? ", which kept selling while the pool was thinner" : ""}.${thinLine}`;
    return { text, values };
  }
  // Naive DCA ahead: either Steward held tokens that lost value, or the small slices paid less impact.
  const held = unsoldShare >= 1 && r.endPriceUsd < naiveAvgPrice;
  const text = held
    ? `Naive DCA ahead by ${gap}: Steward's caps left ${v("planUnsoldShare", unsoldShare, "pct", "Share of the bag Steward left unsold")} of the bag unsold, valued at the end price ${v("endPrice", r.endPriceUsd, "price", "End price")}, below Naive DCA's average sale price ${v("naiveAvgPrice", naiveAvgPrice, "price", "Naive DCA average sale price")}.${thinLine}`
    : `Naive DCA ahead by ${gap}: its small hourly slices paid ${v("naiveImpact", weighted(r.naiveReplay), "bps", "Naive DCA average impact")} average impact against ${v("planImpact", weighted(sold), "bps", "Steward average impact")} for Steward's larger tranches.${thinLine}`;
  return { text, values };
}
