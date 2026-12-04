import { randomUUID } from "node:crypto";
import {
  buildHoldingReport,
  derive,
  holderRace,
  makeSource,
  reportTotals,
  sourced,
  type ExitReport,
  type HoldingInputs,
  type Holder,
  type HoldingReport,
  type ReportParams,
  type Sourced,
  type StewardEvent,
} from "@steward/core";
import { getAdapters, isOnBondingCurve, mapLimit, pickMainPool, NATIVE_SOL, STABLE_MINTS, WSOL_MINT, type Adapters, type PoolInfo } from "@steward/adapters";

export const DEFAULT_PARAMS: ReportParams = { maxImpactBps: 200, maxParticipationPct: 10, holderThresholdPp: 2 };

export type Progress = (msg: string) => void;

type Candidate = {
  mint: string;
  symbol: string;
  name: string;
  decimals: number;
  coingeckoCoinId: string | null;
  balance: Sourced<number>;
  priceUsd: Sourced<number> | null;
  valueUsd: Sourced<number> | null;
};

const DAY = 86_400_000;

/** Probe and three sizes: a small reference sale, then a quarter, half and all of the position. */
export function quoteSizes(positionTokens: number, priceUsd: number): number[] {
  const probe = Math.min(positionTokens * 0.25, priceUsd > 0 ? 20 / priceUsd : positionTokens * 0.01);
  const sizes = [probe, positionTokens * 0.25, positionTokens * 0.5, positionTokens];
  return [...new Set(sizes.filter((s) => s > 0).map((s) => Number(s.toPrecision(12))))].sort((a, b) => a - b);
}

/** Sum of a field across pools, as one derived value. */
function sumPools(pools: PoolInfo[], pick: (p: PoolInfo) => Sourced<number>, label: string, at: string, key: string): Sourced<number> {
  return derive("sumPools", pools.reduce((a, p) => a + pick(p).value, 0), pools.map(pick), at, { unit: "usd", label, key });
}

/** Net change of each top holder over seven days, from their DEX trades. */
export async function holderFlows(a: Adapters, mint: string, holders: Sourced<Holder[]>, exclude: Set<string>, at: string) {
  const list = holders.value.filter((h) => !exclude.has(h.address) && !/\b(lp|pool|amm)\b/i.test(h.label ?? "")).slice(0, 10);
  const now = Date.now();
  const flows = await mapLimit(list, 4, async (h) => {
    try {
      const r = await a.coingecko.walletNetFlow(h.address, mint, now - 7 * DAY, now);
      const label = `Net 7 day token ${r.method === "transfers" ? "transfers" : "DEX trades"} of ${h.address.slice(0, 4)}…${h.address.slice(-4)}`;
      return { address: h.address, net: r.net, value: sourced(r.net, r.source, `net:${h.address}`, { unit: "tokens", label }) };
    } catch {
      return { address: h.address, net: 0, value: null };
    }
  });
  const record: Record<string, number> = {};
  for (const f of flows) record[f.address] = f.net;
  const perHolder = flows.map((f) => f.value).filter((v): v is Sourced<number> => !!v);
  return { net: derive("walletNetChange", record, [holders, ...perHolder], at, { label: "Top holders' 7 day net flows", key: mint }), perHolder };
}

/**
 * Checks the holder race for one token right now: the top holders' seven-day net flows against the
 * alarm line. Null when Coingecko cannot give holders or flows.
 */
export async function holderAlarmNow(a: Adapters, mint: string, thresholdPp = 2) {
  const now = new Date().toISOString();
  const holders = await a.coingecko.topHolders(mint, 20).catch(() => null);
  if (!holders) return null;
  const pools = await a.coingecko.tokenPools(mint).catch(() => []);
  const exclude = new Set(pools.map((p) => p.address));
  const flows = await holderFlows(a, mint, holders, exclude, now).catch(() => null);
  return flows ? holderRace(holders.value, flows.net.value, { exclude, thresholdPp }) : null;
}

async function buildOne(a: Adapters, c: Candidate, pnl: Map<string, any>, params: ReportParams, at: string): Promise<HoldingReport | { skip: string }> {
  const errors: string[] = [];
  let info: Awaited<ReturnType<Adapters["coingecko"]["tokenInfo"]>> | null = null;
  try {
    info = await a.coingecko.tokenInfo(c.mint);
  } catch (e) {
    errors.push(`token info unavailable: ${(e as Error).message.slice(0, 120)}`);
  }
  const [pools, launch] = await Promise.all([
    a.coingecko.tokenPools(c.mint).catch(() => [] as PoolInfo[]),
    // Only a launch record: life stage and launch terms. Prices and pools stay with Coingecko.
    a.stonkfun ? a.stonkfun.token(c.mint).catch(() => null) : Promise.resolve(null),
  ]);
  const main = pickMainPool(pools);
  // A StonkFun token still on its bonding curve has no DEX pool yet. It can still be sold against
  // the curve, so price it from Jupiter's route there when one exists, with StonkFun's price as
  // the mark if the wallet balance carried none.
  const onCurve = !main && !!launch && isOnBondingCurve(launch.value);
  const curvePct = launch?.value.graduationProgress ?? null;
  const curveWhere = `still on StonkFun's bonding curve${curvePct !== null ? ` (${Math.round(curvePct)}% of the way to a pool)` : ""}`;
  if (!main && !onCurve) return { skip: "no DEX pool on Coingecko" };
  const stonkPrice =
    onCurve && launch!.value.priceUsd !== null && launch!.value.priceUsd > 0
      ? derive("stonkfunPrice", launch!.value.priceUsd, [launch!], at, { unit: "price", label: "Price on StonkFun's bonding curve", key: c.mint })
      : null;
  const price = c.priceUsd ?? main?.tokenPriceUsd ?? stonkPrice;
  if (!price) return { skip: `${curveWhere}, and neither Coingecko nor StonkFun gave a price` };
  const marked =
    c.valueUsd ?? derive("markedValue", c.balance.value * price.value, [c.balance, price], at, { unit: "usd", label: "Marked value", key: c.mint });

  const [ohlcv, holders, transferFee] = await Promise.all([
    !main
      ? Promise.resolve(null)
      : a.coingecko.poolOhlcvHourly(main.address, c.mint, 168).catch((e) => {
      errors.push(`pool candles unavailable: ${(e as Error).message.slice(0, 120)}`);
      return null;
    }),
    a.coingecko.topHolders(c.mint, 20).catch((e) => {
      errors.push(`top holders unavailable: ${(e as Error).message.slice(0, 120)}`);
      return null;
    }),
    // Token-2022 transfer tax, read from the mint on chain. Most tokens have none.
    a.solana.transferFee(c.mint).catch((e) => {
      errors.push(`transfer tax unreadable: ${(e as Error).message.slice(0, 120)}`);
      return null;
    }),
  ]);
  const exclude = new Set(pools.map((p) => p.address));
  const flows = holders ? await holderFlows(a, c.mint, holders, exclude, at) : null;

  const quotes = [];
  for (const size of quoteSizes(c.balance.value, price.value)) {
    const label = size === c.balance.value ? "Jupiter quote, full position" : `Jupiter quote, ${((100 * size) / c.balance.value).toPrecision(2)}% of position`;
    try {
      const q = await a.jupiter.quoteSell(c.mint, size, c.decimals, label);
      if (q) quotes.push(q);
    } catch (e) {
      errors.push(`Jupiter quote failed: ${(e as Error).message.slice(0, 120)}`);
    }
  }
  if (quotes.length === 0) {
    if (onCurve) return { skip: `${curveWhere}, and Jupiter has no route to the curve yet, so it can only be sold on the token's StonkFun page` };
    errors.push("Jupiter returned no route");
  }

  const decimals = Number.isFinite(c.decimals) ? c.decimals : info?.decimals ?? 0;
  const inputs: HoldingInputs = {
    mint: c.mint,
    symbol: c.symbol || info?.symbol || "?",
    name: c.name || info?.name || c.mint,
    decimals,
    coingeckoCoinId: c.coingeckoCoinId ?? info?.coingeckoCoinId ?? null,
    poolAddress: main?.address ?? null,
    balanceTokens: c.balance,
    priceUsd: price,
    markedUsd: marked,
    quotes,
    ohlcvHourly: ohlcv,
    // On the curve there is no pool history: volume, liquidity and so days to exit stay unknown.
    mainPoolH24VolumeUsd: main?.volumeH24Usd ?? null,
    allPoolsH24VolumeUsd: main ? sumPools(pools, (p) => p.volumeH24Usd, "Volume 24h, all pools", at, `${c.mint}:24`) : null,
    allPoolsH1VolumeUsd: main ? sumPools(pools, (p) => p.volumeH1Usd, "Volume last hour, all pools", at, `${c.mint}:1`) : null,
    reserveUsd: main ? sumPools(pools, (p) => p.reserveUsd, "Liquidity, all pools", at, `${c.mint}:r`) : null,
    holders,
    holderNetChange: flows?.net ?? null,
    excludeAddresses: [...exclude],
    security: info
      ? { mintAuthority: info.mintAuthority, freezeAuthority: info.freezeAuthority, honeypot: info.honeypot, verified: info.verified, gtScore: info.gtScore }
      : { mintAuthority: null, freezeAuthority: null, honeypot: null, verified: null, gtScore: null },
    pnl: pnl.get(c.mint) ?? null,
    transferFee,
    errors,
  };
  const report = buildHoldingReport(inputs, params, at);
  if (flows) report.evidence.push(...flows.perHolder);
  const devAddress = info?.developerAddress?.value ?? null;
  report.dev = devAddress ? { address: devAddress, holdingPct: info!.developerHoldingPct } : null;
  if (launch) {
    const l = launch.value;
    report.launch = {
      launchpad: "stonkfun",
      status: l.status,
      onBondingCurve: isOnBondingCurve(l),
      graduationProgress: l.graduationProgress,
      createdAt: l.createdAt,
      graduatedAt: l.graduatedAt,
      quoteSymbol: l.quote?.symbol ?? null,
      feeModel: l.feeModel,
      transferFeeBps: l.transferFeeBps,
      sourceId: launch.id,
    };
    report.evidence.push(launch);
    if (onCurve)
      report.flags.unshift({
        code: "bonding_curve",
        text: `${curveWhere[0].toUpperCase()}${curveWhere.slice(1)}: sales go against the curve, so there is no pool volume and no days-to-exit estimate. Realisable value is Jupiter's route to the curve`,
        valueId: launch.id,
      });
    // StonkFun knows the launch tax. If the mint read failed, say so rather than stay silent.
    if (!report.tax && l.transferFeeBps && l.transferFeeBps > 0)
      report.flags.push({
        code: "transfer_tax",
        text: `StonkFun lists a ${l.transferFeeBps / 100}% transfer tax that could not be confirmed on chain; realisable value does not include it`,
        valueId: launch.id,
      });
  }
  return report;
}

async function candidates(a: Adapters, wallet: string, progress: Progress): Promise<{ list: Candidate[]; source: ExitReport["balanceSource"]; error?: string }> {
  try {
    const balances = await a.coingecko.walletBalances(wallet);
    const list = balances
      .filter((b) => b.tokenType !== "native" && b.mint !== NATIVE_SOL && b.mint !== WSOL_MINT && !STABLE_MINTS.has(b.mint))
      .map((b) => ({ ...b }));
    if (list.length > 0) return { list, source: "coingecko" };
    progress("Coingecko returned no token balances; reading balances from Solana RPC");
  } catch (e) {
    progress(`Coingecko wallet balances failed (${(e as Error).message.slice(0, 80)}); reading balances from Solana RPC`);
  }
  const rpc = await a.solana.tokenHoldings(wallet);
  const list: Candidate[] = [];
  for (const h of rpc.filter((h) => !STABLE_MINTS.has(h.mint) && h.mint !== WSOL_MINT)) {
    list.push({ mint: h.mint, symbol: "", name: "", decimals: h.decimals, coingeckoCoinId: null, balance: h.balance, priceUsd: null, valueUsd: null });
  }
  // Price each from its main pool so they can be ranked by value.
  await mapLimit(list, 4, async (c) => {
    const pools = await a.coingecko.tokenPools(c.mint).catch(() => []);
    const main = pickMainPool(pools);
    if (main) c.priceUsd = main.tokenPriceUsd;
    try {
      const info = await a.coingecko.tokenInfo(c.mint);
      c.symbol = info.symbol;
      c.name = info.name;
      c.coingeckoCoinId = info.coingeckoCoinId;
    } catch {
      c.symbol = c.mint.slice(0, 4);
    }
    if (c.priceUsd)
      c.valueUsd = derive("markedValue", c.balance.value * c.priceUsd.value, [c.balance, c.priceUsd], new Date().toISOString(), { unit: "usd", label: "Marked value", key: c.mint });
  });
  return { list: list.filter((c) => c.valueUsd).sort((x, y) => y.valueUsd!.value - x.valueUsd!.value), source: "solana_rpc" };
}

export type BuildReportOptions = { params?: Partial<ReportParams>; maxHoldings?: number; minValueUsd?: number; mints?: string[]; progress?: Progress };

/**
 * Coingecko has no price for a token still on a launchpad curve, so without this it would be
 * dropped as "no price" before anyone looked. For up to 20 unpriced holdings, asks StonkFun
 * whether it launched the token and takes its curve price as the mark.
 */
async function priceFromStonkfun(a: Adapters, list: Candidate[], at: string, progress: Progress) {
  if (!a.stonkfun) return;
  const unpriced = list.filter((c) => !c.valueUsd).slice(0, 20);
  if (!unpriced.length) return;
  progress("Asking StonkFun about unpriced tokens");
  await mapLimit(unpriced, 4, async (c) => {
    const launch = await a.stonkfun!.token(c.mint).catch(() => null);
    const p = launch?.value.priceUsd;
    if (!launch || !p || !(p > 0)) return;
    c.priceUsd = derive("stonkfunPrice", p, [launch], at, { unit: "price", label: "Price on StonkFun", key: c.mint });
    c.valueUsd = derive("markedValue", c.balance.value * p, [c.balance, c.priceUsd], at, { unit: "usd", label: "Marked value at StonkFun's price", key: c.mint });
    if (!c.symbol) c.symbol = launch.value.symbol;
  });
}

/** Builds the exit report for a wallet and records it in the event log. */
export async function buildExitReport(wallet: string, opts: BuildReportOptions = {}): Promise<ExitReport> {
  const a = getAdapters();
  const progress = opts.progress ?? (() => {});
  const params = { ...DEFAULT_PARAMS, ...opts.params };
  const at = new Date().toISOString();
  const scanId = randomUUID();
  progress("Reading wallet balances from Coingecko");
  const { list, source } = await candidates(a, wallet, progress);
  await priceFromStonkfun(a, list, at, progress);
  const minValue = opts.minValueUsd ?? 10;
  const skipped: ExitReport["skipped"] = [];
  let chosen = list.filter((c) => {
    if (opts.mints?.length) return opts.mints.includes(c.mint);
    if (!c.valueUsd || c.valueUsd.value < minValue) {
      skipped.push({ mint: c.mint, symbol: c.symbol, reason: c.valueUsd ? "below the minimum value" : "no price" });
      return false;
    }
    return true;
  });
  const max = opts.maxHoldings ?? 6;
  for (const c of chosen.slice(max)) skipped.push({ mint: c.mint, symbol: c.symbol, reason: `outside the top ${max} by value` });
  chosen = chosen.slice(0, max);
  await a.store.append({ run_id: scanId, type: "wallet_scanned", payload: { wallet, at, holdings: list.length, chosen: chosen.map((c) => c.mint), balanceSource: source } });

  progress("Reading PnL");
  const pnl = await a.coingecko.walletPnl(wallet).catch(() => new Map());
  let done = 0;
  const results = await mapLimit(chosen, 3, async (c) => {
    progress(`Checking ${c.symbol || c.mint.slice(0, 6)}: pools, volume, holders, Jupiter quotes`);
    try {
      return { c, r: await buildOne(a, c, pnl, params, at) };
    } catch (e) {
      return { c, r: { skip: `failed: ${(e as Error).message.slice(0, 160)}` } };
    } finally {
      done++;
      progress(`Finished ${done} of ${chosen.length}`);
    }
  });
  const holdings: HoldingReport[] = [];
  for (const { c, r } of results) {
    if ("skip" in r) skipped.push({ mint: c.mint, symbol: c.symbol, reason: r.skip });
    else holdings.push(r);
  }
  const report: ExitReport = { scanId, wallet, builtAt: at, params, holdings, skipped, totals: reportTotals(holdings, at), balanceSource: source };
  // holdingCount lets the report list read one number instead of every holding.
  await a.store.append({ run_id: scanId, type: "report_built", payload: { ...report, holdingCount: holdings.length } });
  progress("Done");
  return report;
}

export async function getReport(scanId: string): Promise<ExitReport | null> {
  const events: StewardEvent[] = await getAdapters().store.listRun(scanId);
  const ev = events.filter((e) => e.type === "report_built").pop();
  return (ev?.payload as ExitReport) ?? null;
}

export async function recentReports(limit = 20): Promise<Array<{ scanId: string; wallet: string; builtAt: string; holdings: number | null }>> {
  const rows = await getAdapters().store.listSummaries("report_built", limit, { wallet: ["wallet"], builtAt: ["builtAt"], holdingCount: ["holdingCount"] });
  return rows.map((r) => ({
    scanId: r.run_id,
    wallet: String(r.wallet ?? ""),
    builtAt: String(r.builtAt ?? r.created_at),
    // Reports saved before holdingCount existed have no count.
    holdings: typeof r.holdingCount === "number" ? r.holdingCount : null,
  }));
}

export { makeSource };
