import { backtest, ImpactCurve, vwap, type BacktestResult, type Sourced } from "@steward/core";
import { getAdapters, pickMainPool } from "@steward/adapters";
import { quoteSizes } from "./report";

export type BacktestRequest = {
  mint: string;
  positionUsd?: number;
  positionTokens?: number;
  startDaysAgo?: number;
  deadlineHours?: number;
  maxImpactBps?: number;
  maxParticipationPct?: number;
  sellFraction?: number;
};

export type BacktestReport = BacktestResult & {
  mint: string;
  symbol: string;
  poolAddress: string;
  positionTokens: number;
  startAt: string;
  endAt: string;
  sources: Sourced<unknown>[];
  params: Required<Omit<BacktestRequest, "positionTokens" | "positionUsd">> & { positionUsdAtStart: number };
};

const HOUR = 3600;

/** Replays a plan on past data for one token. Every output is an estimate. */
export async function runBacktest(req: BacktestRequest): Promise<BacktestReport> {
  const a = getAdapters();
  const startDaysAgo = req.startDaysAgo ?? 7;
  const deadlineHours = req.deadlineHours ?? 72;
  const mandate = {
    sellFraction: req.sellFraction ?? 1,
    deadlineHours,
    maxImpactBps: req.maxImpactBps ?? 200,
    maxParticipationPct: req.maxParticipationPct ?? 10,
  };
  const pools = await a.coingecko.tokenPools(req.mint);
  const main = pickMainPool(pools);
  if (!main) throw new Error("No pool for this token on Coingecko");
  const info = await a.coingecko.tokenInfo(req.mint).catch(() => null);
  const decimals = info?.decimals ?? 6;
  const priceNow = main.tokenPriceUsd.value;

  const nowS = Math.floor(Date.now() / 1000 / HOUR) * HOUR;
  const startTs = nowS - Math.round(startDaysAgo * 24) * HOUR;
  const endTs = startTs + deadlineHours * HOUR;
  const before = Math.min(endTs, nowS);
  const hours = Math.min(1000, Math.ceil((before - (startTs - 7 * 24 * HOUR)) / HOUR) + 1);
  const candles = await a.coingecko.poolOhlcvHourly(main.address, req.mint, hours, before);
  const startCandle = candles.value.find((c) => c[0] >= startTs);
  if (!startCandle) throw new Error("Not enough price history in this pool for that start date");

  const positionTokens = req.positionTokens ?? (req.positionUsd ?? 5000) / startCandle[1];
  // Quote today's curve out to twice the position so thinner past pools can still be priced.
  const quotes = [];
  for (const size of [...quoteSizes(positionTokens, priceNow), positionTokens * 2]) {
    const q = await a.jupiter.quoteSell(req.mint, size, decimals, "Jupiter quote (today's curve)");
    if (q) quotes.push(q);
  }
  if (quotes.length === 0) throw new Error("Jupiter has no route for this token today, so impact cannot be modelled");
  const curveNow = new ImpactCurve(quotes.map((q) => q.value));
  const liq = await a.coingecko.liquidityEvents(main.address).catch(() => null);
  const liquidityEvents = liq ? liq.value.filter((e) => e.ts >= startTs) : null;

  const input = {
    mint: req.mint,
    poolAddress: main.address,
    positionTokens,
    startTs,
    mandate,
    candles: candles.value,
    curveNow,
    priceNowUsd: priceNow,
    liquidityNowUsd: main.reserveUsd.value,
    liquidityEvents,
  };
  const first = backtest(input);

  // Second pass: price each replayed tranche at the volume-weighted price of historical trades in its hour.
  const vwapByHour: Record<number, number> = {};
  const tradeSources: Sourced<unknown>[] = [];
  for (const r of first.replay.slice(0, 24)) {
    const ts = Math.floor(Date.parse(r.at) / 1000);
    try {
      const trades = await a.coingecko.poolTradesRange(main.address, req.mint, ts * 1000, (ts + HOUR) * 1000 - 1);
      const v = vwap(trades.value);
      if (v) vwapByHour[ts] = v;
      tradeSources.push({ ...trades, value: `${trades.value.length} trades` });
    } catch {
      // keep the typical price for this hour
    }
  }
  const result = Object.keys(vwapByHour).length ? backtest({ ...input, vwapByHour }) : first;

  return {
    ...result,
    mint: req.mint,
    symbol: info?.symbol ?? req.mint.slice(0, 6),
    poolAddress: main.address,
    positionTokens,
    startAt: new Date(startTs * 1000).toISOString(),
    endAt: new Date(endTs * 1000).toISOString(),
    sources: [{ ...candles, value: `${candles.value.length} hourly candles` }, ...quotes, ...(liq ? [{ ...liq, value: `${liq.value.length} liquidity events` }] : []), ...tradeSources],
    params: { mint: req.mint, startDaysAgo, ...mandate, positionUsdAtStart: positionTokens * startCandle[1] },
  };
}

/** Picks tokens for a backtest sample, including tokens whose price has collapsed. */
export async function backtestSample(perBand = 3, dead = 10): Promise<Array<{ mint: string; symbol: string; band: string }>> {
  const a = getAdapters();
  const mints = await a.coingecko.solanaMintsByCoinId();
  const bands: Array<[string, Record<string, string | number>]> = [
    ["$1M-$5M", { market_cap_usd_min: 1e6, market_cap_usd_max: 5e6, order: "volume_desc" }],
    ["$5M-$20M", { market_cap_usd_min: 5e6, market_cap_usd_max: 2e7, order: "volume_desc" }],
    ["$20M-$50M", { market_cap_usd_min: 2e7, market_cap_usd_max: 5e7, order: "volume_desc" }],
    ["dead", { market_cap_usd_max: 2e6, price_change_percentage_duration: "30d", price_change_percentage_max: -70, order: "volume_desc" }],
  ];
  const out: Array<{ mint: string; symbol: string; band: string }> = [];
  for (const [band, params] of bands) {
    const want = band === "dead" ? dead : perBand;
    const coins = await a.coingecko.megafilter({ ...params, per_page: 100 }).catch(() => []);
    for (const c of coins) {
      const mint = mints.get(c.id);
      if (!mint || out.some((o) => o.mint === mint)) continue;
      out.push({ mint, symbol: String(c.symbol).toUpperCase(), band });
      if (out.filter((o) => o.band === band).length >= want) break;
    }
  }
  return out;
}
