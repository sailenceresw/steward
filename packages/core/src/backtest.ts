import type { ImpactCurve } from "./impact";
import { volumeProfile } from "./metrics";
import { planExit, type ImpactModel } from "./planner";
import type { Candle, LiquidityEvent, Mandate } from "./types";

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
  name: "sell_all_now" | "steward_plan" | "hold";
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
  strategies: StrategyResult[];
  replay: Array<{ at: string; plannedTokens: number; soldTokens: number; priceUsd: number; impactBps: number; proceedsUsd: number; hourVolumeUsd: number }>;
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
      `Tokens left unsold at the deadline are valued at the end price, not at a realisable price.`,
      keep > 0 ? `Only the share named in the mandate is simulated; the rest of the position is ignored.` : `The whole position is simulated.`,
    ],
    startPriceUsd: startPrice,
    endPriceUsd: endPrice,
    depthSource: useEvents ? "liquidity_events" : "constant",
    strategies: [mk("sell_all_now", sellAll, 0), mk("steward_plan", proceeds, unsold), mk("hold", 0, P)].map((s) =>
      s.name === "hold" ? { ...s, proceedsUsd: 0, unsoldTokens: P, unsoldValueUsd: hold, totalUsd: hold, vsSellAllBps: sellAll > 0 ? (hold / sellAll - 1) * 10_000 : 0 } : s,
    ),
    replay,
  };
}
