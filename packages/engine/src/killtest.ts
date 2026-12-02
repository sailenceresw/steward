import { ImpactCurve, daysToExit, exitScore, holderRace, volumeProfile } from "@steward/core";
import { getAdapters, mapLimit, pickMainPool, type Adapters } from "@steward/adapters";
import { holderFlows } from "./report";

export type KillTestRow = {
  band: string;
  symbol: string;
  mint: string;
  priceUsd: number | null;
  impactBps: { usd500: number | null; usd2000: number | null; usd10000: number | null };
  volume24hUsd: number | null;
  daysToExit10k: number | null;
  holderDeltaPp: number | null;
  holderData: boolean;
  tradeData: boolean;
  liquidityEvents: number | null;
  livePool: boolean;
  exitScore: number | null;
  rankImpact?: number;
  rankSteward?: number;
  error?: string;
};

export type KillTestResult = {
  rows: KillTestRow[];
  checks: { holderAndTrades: { pass: boolean; count: number }; rankingsDiffer: { pass: boolean; count: number }; daysToExit: { pass: boolean; computed: number; livePools: number } };
  pass: boolean;
  coingeckoCalls: number;
};

const BANDS: Array<[string, Record<string, string | number>]> = [
  ["$1M-$5M", { market_cap_usd_min: 1e6, market_cap_usd_max: 5e6, order: "volume_desc" }],
  ["$5M-$20M", { market_cap_usd_min: 5e6, market_cap_usd_max: 2e7, order: "volume_desc" }],
  ["$20M-$50M", { market_cap_usd_min: 2e7, market_cap_usd_max: 5e7, order: "volume_desc" }],
  ["lost liquidity", { market_cap_usd_max: 3e6, price_change_percentage_duration: "30d", price_change_percentage_max: -70, order: "volume_desc" }],
];

async function pickTokens(a: Adapters, perBand: number, log: (s: string) => void) {
  const mints = await a.coingecko.solanaMintsByCoinId();
  const picked: Array<{ band: string; symbol: string; mint: string }> = [];
  for (const [band, params] of BANDS) {
    const coins = await a.coingecko.megafilter({ ...params, per_page: 100 }).catch((e) => {
      log(`megafilter failed for ${band}: ${(e as Error).message.slice(0, 120)}`);
      return [];
    });
    let n = 0;
    for (const c of coins) {
      const mint = mints.get(c.id);
      if (!mint || picked.some((p) => p.mint === mint)) continue;
      picked.push({ band, symbol: String(c.symbol).toUpperCase(), mint });
      if (++n >= perBand) break;
    }
    log(`${band}: picked ${n}`);
  }
  return picked;
}

async function measure(a: Adapters, t: { band: string; symbol: string; mint: string }): Promise<KillTestRow> {
  const row: KillTestRow = {
    ...t,
    priceUsd: null,
    impactBps: { usd500: null, usd2000: null, usd10000: null },
    volume24hUsd: null,
    daysToExit10k: null,
    holderDeltaPp: null,
    holderData: false,
    tradeData: false,
    liquidityEvents: null,
    livePool: false,
    exitScore: null,
  };
  try {
    const at = new Date().toISOString();
    const pools = await a.coingecko.tokenPools(t.mint);
    const main = pickMainPool(pools);
    if (!main) throw new Error("no pool");
    const info = await a.coingecko.tokenInfo(t.mint).catch(() => null);
    const decimals = info?.decimals ?? 6;
    const price = main.tokenPriceUsd.value;
    row.priceUsd = price;
    row.volume24hUsd = pools.reduce((x, p) => x + p.volumeH24Usd.value, 0);
    row.livePool = main.reserveUsd.value > 1000 && row.volume24hUsd > 0;

    // Jupiter quotes for $500, $2,000 and $10,000 sells, plus a small probe for the reference price.
    const quotes = [];
    for (const usd of [20, 500, 2000, 10000]) {
      const q = await a.jupiter.quoteSell(t.mint, usd / price, decimals).catch((e) => {
        row.error = `Jupiter: ${(e as Error).message.slice(0, 120)}`;
        return null;
      });
      if (q) quotes.push(q.value);
    }
    let curve: ImpactCurve | null = null;
    if (quotes.length) {
      curve = new ImpactCurve(quotes);
      row.impactBps = { usd500: curve.impactAt(500 / price), usd2000: curve.impactAt(2000 / price), usd10000: curve.impactAt(10000 / price) };
    }

    const [ohlcv, holders, trades, liq] = await Promise.all([
      a.coingecko.poolOhlcvHourly(main.address, t.mint, 168).catch(() => null),
      a.coingecko.topHolders(t.mint, 20).catch(() => null),
      a.coingecko.poolTradesRange(main.address, t.mint, Date.now() - 86_400_000, Date.now()).catch(() => null),
      a.coingecko.liquidityEvents(main.address, 1).catch(() => null),
    ]);
    row.tradeData = !!trades && trades.value.length > 0;
    row.liquidityEvents = liq ? liq.value.length : null;
    if (holders && holders.value.length > 0) {
      row.holderData = true;
      const flows = await holderFlows(a, t.mint, holders, new Set(pools.map((p) => p.address)), at);
      const hr = holderRace(holders.value, flows.net.value, { exclude: new Set(pools.map((p) => p.address)) });
      row.holderDeltaPp = hr?.deltaPp ?? null;
    }
    if (ohlcv && curve && row.livePool) {
      const vp = volumeProfile(ohlcv.value);
      const capUsd = curve.maxTokensForImpact(200) * curve.refPriceUsd;
      const d = daysToExit(10_000, vp.hourlyUsd, 10, capUsd);
      row.daysToExit10k = Number.isFinite(d.days) ? d.days : null;
    }
    if (row.impactBps.usd2000 !== null)
      row.exitScore = exitScore({ impactBps: row.impactBps.usd2000, daysToExit: row.daysToExit10k ?? Infinity, holderDeltaPp: row.holderDeltaPp });
  } catch (e) {
    row.error = (e as Error).message.slice(0, 200);
  }
  return row;
}

/** The day-2 go or pivot test from the proposal. */
export async function runKillTest(opts: { perBand?: number; log?: (s: string) => void } = {}): Promise<KillTestResult> {
  const a = getAdapters();
  const log = opts.log ?? (() => {});
  const tokens = await pickTokens(a, opts.perBand ?? 5, log);
  log(`Measuring ${tokens.length} tokens (Jupiter keyless is slow, about 15 seconds per token)`);
  let n = 0;
  const rows = await mapLimit(tokens, 2, async (t) => {
    const r = await measure(a, t);
    log(`[${++n}/${tokens.length}] ${t.symbol} ${r.error ? `error: ${r.error}` : "ok"}`);
    return r;
  });

  const ranked = rows.filter((r) => r.impactBps.usd2000 !== null && r.exitScore !== null);
  [...ranked].sort((x, y) => x.impactBps.usd2000! - y.impactBps.usd2000!).forEach((r, i) => (r.rankImpact = i + 1));
  [...ranked].sort((x, y) => x.exitScore! - y.exitScore!).forEach((r, i) => (r.rankSteward = i + 1));
  const differ = ranked.filter((r) => r.rankImpact !== r.rankSteward).length;
  const holderAndTrades = rows.filter((r) => r.holderData && r.tradeData).length;
  const livePools = rows.filter((r) => r.livePool);
  const computed = livePools.filter((r) => r.daysToExit10k !== null).length;

  const checks = {
    holderAndTrades: { pass: holderAndTrades >= Math.ceil(rows.length * 0.75), count: holderAndTrades },
    rankingsDiffer: { pass: differ >= 5, count: differ },
    daysToExit: { pass: livePools.length > 0 && computed === livePools.length, computed, livePools: livePools.length },
  };
  return { rows, checks, pass: checks.holderAndTrades.pass && checks.rankingsDiffer.pass && checks.daysToExit.pass, coingeckoCalls: a.coingecko.calls };
}
