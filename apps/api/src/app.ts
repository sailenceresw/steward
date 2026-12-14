import { CHART_CANDLES, CHART_FEEDS, CHART_INTERVALS, DAYS_PER_PAGE, groupCandles, ImpactCurve, parseRule, TAKE_PROFIT_QUESTION, type Candle, type ChartInterval, type ExitRow, type FigureSource, type RowSources, type GuardOutcome, type HoldingRef, type Mandate } from "@steward-pocket/desk";
import { describeTrigger, launchCooldown, quoteNetFactor, STOP_LOSS_KINDS, watchesPrice, type DevSale, type EventType, type GuardContext } from "@steward/core";
import { adviceFor } from "./advice";
import { MIN_USD, partThatFits, slotForRest, soldLastHourUsd, type Fit } from "./fit";
import { armWatch, checkDue, closesSince, creatorSales, decide, developerOf, isWatching, mapWalletTrades, PROBE_USD } from "./trigger";
import { chargeCall, budgetView } from "./budget";
import { asCoreLiquidity, coreMandate, planWithCore, runChecks, volumeHour, type LaunchCheck, type LiquidityHour } from "./checks";
import { CoinGecko, CoinGeckoError, holderNetFromTrades, largestTradeUsd, launchStage, mapHolders, mapLiquidity, mapOhlcv, mapPools, mapTokenMeta, mapTraderTrades, mapWalletBalances, type FetchLike } from "./coingecko";
import type { Env } from "./env";
import { jupiterQuotes, jupiterSwap } from "./jupiter";
import { assembleRow, fixtureCatalog, fixtureRows, hourlyForPlan, PAPER_BOOK, quotesFor, rankRows, saleTax, type MarketParts } from "./market";
import { addressFromText, resolveAddress } from "./resolve";
import { appendEvent, executionView, mapPoolTrades, phoneReplay, planPayload, runFills, scoreFill, type Score } from "./replay";
import { StonkFun, withStonkLaunch } from "./stonkfun";
import { TransferFees } from "./tax";
import { type RunMarket, type RunRecord, type Store, type TrancheState } from "./store";
import { verifyWalletMessage } from "./verify";
import type { GenesisResult } from "./genesis";
import { DRIP_LAMPORTS, ENOUGH_LAMPORTS, type Dripper } from "./drip";
import { indexSolanaPlatforms, nativeSol, parseTokenAccounts, SolanaCoinIndex, TOKEN_2022, TOKEN_PROGRAM, unpriced, type ChainHolding, type UnpricedHolding } from "./tokens";
import { ALL_MAX_PAGE, ALL_PER_PAGE, coinIds, mapSearch, mapTop, mapTrending, SEARCH_PATH, SEARCH_TTL, TOP_PARAMS, TOP_PATH, TOP_SKIP_CATEGORIES, TOP_SKIP_TTL, TOP_TTL, topSkipParams, TRENDING_PATH, TRENDING_TTL } from "./trending";
import { watchRows } from "./watch";

export const ATTRIBUTION = "Data by Coingecko API";

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/** `data` carries the run id, so tapping the push opens that run. */
export type PushFn = (token: string, title: string, body: string, data?: { runId: string; autosign: boolean }) => Promise<void>;

export type AppDeps = {
  env: Env;
  store: Store;
  fetch: FetchLike;
  now?: () => number;
  genesis?: (wallet: string) => Promise<GenesisResult>;
  push?: PushFn;
  /** Devnet drip for judges. Null or missing answers 503. */
  drip?: Dripper | null;
};

type Built = { parts: MarketParts; row: Omit<ExitRow, "quoteRank" | "exitRank" | "harderThanQuote"> };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "content-type",
      "access-control-allow-methods": "GET,POST,OPTIONS",
    },
  });
}

function fail(status: number, error: string): Response {
  return json({ error }, status);
}

async function readBody(req: Request): Promise<any> {
  const text = await req.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw Object.assign(new Error("Request body is not JSON"), { status: 400 });
  }
}

function liquidityOf(parts: MarketParts): LiquidityHour {
  if (!parts.liquidity || !parts.pool) {
    return { kind: "unavailable", reason: "CoinGecko did not return liquidity events for this pool" };
  }
  return {
    kind: "events",
    addedUsd: parts.liquidity.addedUsd,
    removedUsd: parts.liquidity.removedUsd,
    removeEvents: parts.liquidity.removeEvents,
    depthNowUsd: parts.pool.reserveUsd,
  };
}

/** Core's guard context for one tranche. On the phone the supervisor rules only advise, so the limits are the mandate's. */
function guardContext(run: RunRecord, tranche: TrancheState, nowIso: string, fresh: { probe: number | null; impact: number | null }): GuardContext {
  return {
    mandate: coreMandate(run.mandate),
    trancheIndex: tranche.index,
    sizeTokens: tranche.sizeTokens,
    now: nowIso,
    deadline: run.deadline,
    trancheUsd: tranche.sizeTokens * run.row.priceUsd,
    probePriceUsd: fresh.probe,
    marketPriceUsd: run.row.priceUsd > 0 ? run.row.priceUsd : null,
    freshImpactBps: fresh.impact,
    lastHourVolumeUsd: run.row.volumeH1Usd,
    liquidity: asCoreLiquidity(run.liquidity),
    volume: run.volume ?? undefined,
    holderAlarm: run.row.holder?.flagged ?? false,
    alarmAcknowledged: run.acknowledgedHolder,
    killSwitch: run.killed,
    effectiveMaxImpactBps: run.mandate.maxImpactBps,
    effectiveMaxParticipationPct: run.mandate.maxParticipationPct,
  };
}

/**
 * What the launch cooldown needs about a run, or null when it does not apply: a coin StonkFun did not
 * launch, one still on its curve, and runs planned before this check existed.
 */
export function launchCheckFor(run: RunRecord): LaunchCheck | null {
  const stopLossFired = STOP_LOSS_KINDS.has(run.watch?.firedAt ? (run.watch.kind ?? "") : "");
  if (run.launchCheck === "unavailable") return { graduatedAt: null, stopLossFired, unavailable: true };
  const l = run.launch;
  if (l?.launchpad !== "StonkFun" || l.stage !== "graduated" || !l.graduatedAt) return null;
  return { graduatedAt: l.graduatedAt, stopLossFired, unavailable: false };
}

/** A check before a sale reads the market again when the last read is older than this. */
const CHECK_MAX_AGE_MS = 60_000;

/**
 * How old the market may be when the server looks at due sales by itself. A sale that just came due needs a
 * recent read. One that was already announced or held is read again now and then, to spare the shared budget.
 */
function dueMaxAgeMs(t: TrancheState): number {
  return t.alertedDue ? 60 * 60_000 : t.alertedBlock ? 20 * 60_000 : 5 * 60_000;
}

/** Alerts for one cooldown hold go out once, though its reason counts the minutes. */
const COOLDOWN_ALERT_KEY = "launch cooldown";

/** One hold is announced once. Its reason quotes live figures, so the check that failed is the key, not the text. */
function holdKey(outcome: { guard?: string }): string {
  return outcome.guard === "launchCooldown" ? COOLDOWN_ALERT_KEY : (outcome.guard ?? "check");
}

/** Reasons that do not pass with time. Anything else, such as a quiet hour, leaves the sale waiting to be signed later. */
function endsSale(reason: string): boolean {
  return reason.includes("kill switch") || reason.includes("deadline") || reason.startsWith("LP pull") || reason.includes("over the limit");
}

function impactNow(run: RunRecord, size: number): { probe: number | null; impact: number | null } {
  try {
    const curve = new ImpactCurve(run.quotes, run.row.impactSource);
    return { probe: run.mode === "judge" ? run.row.priceUsd : curve.refPriceUsd, impact: curve.impactAt(size) };
  } catch {
    return { probe: null, impact: null };
  }
}

/** The run with the last market read in place of the planning figures. The checks read this, never the plan's old market. */
function atMarket(run: RunRecord): RunRecord {
  const m = run.market;
  return m ? { ...run, row: { ...run.row, ...m.row }, quotes: m.quotes, liquidity: m.liquidity, volume: m.volume, tax: m.tax } : run;
}

/** When the market behind a run was last read: at planning, or at a later check. */
function marketAgeMs(run: RunRecord, nowMs: number): number {
  return nowMs - Date.parse(run.market?.at ?? run.lastRefreshAt);
}

/** USD for this sale at the last market read, after any transfer tax. Null when the pool cannot be priced. */
function paperOutUsd(run: RunRecord, size: number): number | null {
  try {
    return new ImpactCurve(run.quotes, run.row.impactSource).proceedsUsd(size) * quoteNetFactor(size, run.tax);
  } catch {
    return null;
  }
}

/** The part of a due sale that passes now, when only the hour's volume stops the whole of it. `run` carries the market to check against. */
function fitFor(run: RunRecord, tranche: TrancheState, nowMs: number): Fit | null {
  const iso = new Date(nowMs).toISOString();
  const paper = run.mode === "judge" || run.row.impactSource !== "jupiter";
  return partThatFits(run, tranche, nowMs, (t) => guardContext(run, t, iso, impactNow(run, t.sizeTokens)), (ctx) => runChecks(ctx, paper, launchCheckFor(run)));
}

export function createApp(deps: AppDeps) {
  const now = deps.now ?? Date.now;
  const billed = { wallet: "" };
  // In memory on purpose: the free instance restarts often, and a restart only
  // resets limits on devnet SOL, which has no value.
  const drips = new Map<string, number>();
  /** When the server may try again after a failed market read, by run. */
  const marketRetry = new Map<string, number>();
  const dripDay = { day: "", sent: 0, checks: 0 };
  const coins = new SolanaCoinIndex();
  // Transfer fees are a mainnet mint setting; judge mode prices mainnet mints too.
  const fees = new TransferFees(deps.fetch, deps.env.mainnetRpc, now);
  const stonk = deps.env.stonkfunBase ? new StonkFun(deps.fetch, deps.env.stonkfunBase, now) : null;
  const cg = new CoinGecko({
    apiKey: deps.env.apiKey,
    baseUrl: deps.env.apiBase,
    keyHeader: deps.env.keyHeader,
    fetch: deps.fetch,
    onFetch: () => chargeCall(deps.store, billed.wallet, deps.env.dailyBudget, now()),
    now,
  });

  async function softGet(path: string, params: Record<string, string | number | undefined>, ttl: number) {
    try {
      return await cg.get(path, params, ttl);
    } catch (err) {
      if (soft(err)) return null;
      throw err;
    }
  }

  async function loadParts(mint: string, balanceTokens: number, liveImpact: boolean): Promise<Built> {
    const infoPath = `/onchain/networks/solana/tokens/${mint}/info`;
    const poolsPath = `/onchain/networks/solana/tokens/${mint}/pools`;
    const pricePath = `/onchain/simple/networks/solana/token_price/${mint}`;
    const [infoBody, poolsBody, transferFee] = await Promise.all([
      softGet(infoPath, {}, 60 * 60_000),
      softGet(poolsPath, { page: 1 }, 60_000),
      fees.read(mint),
    ]);
    try {
      await coins.coinId(mint, async () => indexSolanaPlatforms(await cg.get("/coins/list", { include_platform: "true" }, 24 * 60 * 60_000)));
    } catch (err) {
      if (err instanceof Error && err.name === "BudgetError") throw err;
    }
    const meta = infoBody ? mapTokenMeta(infoBody, mint) : { symbol: "?", name: mint, decimals: 0, mintAuthority: null, freezeAuthority: null, honeypot: null };
    const allPools = poolsBody ? mapPools(poolsBody, mint) : [];
    let pool = allPools[0] ?? null;
    const launch = launchStage(allPools);
    if (!pool) {
      const priceBody = await softGet(pricePath, {}, 60_000);
      const price = Number((priceBody as any)?.data?.attributes?.token_prices?.[mint]);
      if (price > 0) pool = { address: "", name: "", dex: "", priceUsd: price, reserveUsd: 0, volumeH1Usd: 0, volumeH24Usd: 0 };
    }
    if (!pool || !(pool.priceUsd > 0)) {
      throw Object.assign(new Error("No market data"), { name: "NoMarketData" });
    }
    if (balanceTokens <= 0 && pool && pool.priceUsd > 0) {
      balanceTokens = 0;
    }
    const since = Math.floor(now() / 1000) - 3600;
    // A simple token_price hit has a price and no pool address. Do not call pool routes with an empty id.
    const poolId = pool?.address && BASE58.test(pool.address) ? pool.address : "";
    const ohlcvPath = `/onchain/networks/solana/pools/${poolId}/ohlcv/hour`;
    const ohlcvParams = { aggregate: 1, limit: 168, currency: "usd", token: mint, include_empty_intervals: "true" };
    const holdersPath = `/onchain/networks/solana/tokens/${mint}/top_holders`;
    const tradesPath = `/onchain/networks/solana/pools/${poolId}/trades/range`;
    const tradesParams = { from: new Date(now() - 86_400_000).toISOString().slice(0, 16), to: new Date(now()).toISOString().slice(0, 16), token: mint, per_page: 300 };
    const liqPath = `/onchain/networks/solana/pools/${poolId}/liquidity_events`;
    const [ohlcvBody, holdersBody, tradesBody, liqBody] = await Promise.all([
      poolId ? cg.get(ohlcvPath, ohlcvParams, 15 * 60_000).catch((e) => (soft(e) ? null : Promise.reject(e))) : null,
      cg.get(holdersPath, { holders: 20 }, 10 * 60_000).catch((e) => (soft(e) ? null : Promise.reject(e))),
      poolId ? cg.get(tradesPath, tradesParams, 60_000).catch((e) => (soft(e) ? null : Promise.reject(e))) : null,
      poolId ? cg.get(liqPath, { per_page: 50 }, 60_000).catch((e) => (soft(e) ? null : Promise.reject(e))) : null,
    ]);
    // Where each figure came from, for the phone's source sheet. Paths only: the key is a header.
    const fromCg = (path: string, params: Record<string, string | number>, note?: string): FigureSource => ({
      provider: "CoinGecko",
      endpoint: `GET ${path}`,
      pool: poolId || null,
      fetchedAt: cg.fetchedAt(path, params),
      ...(note ? { note } : {}),
    });
    const priceSource = poolId ? fromCg(poolsPath, { page: 1 }, `Price of the deepest pool${pool.name ? `, ${pool.name}` : ""}.`) : { ...fromCg(pricePath, {}, "No pool, so a listed token price."), pool: null };
    const sources: RowSources = {
      price: priceSource,
      cashOut: fromCg(poolsPath, { page: 1 }, "Paper impact from the pool reserve, the same curve a constant-product pool follows."),
      liquidity: fromCg(poolsPath, { page: 1 }, "Pool reserve and 1 hour and 24 hour volume."),
      security: { ...fromCg(infoPath, {}), pool: null },
      tax: { provider: "Solana RPC", endpoint: "getAccountInfo (Token-2022 transfer fee extension)", pool: null, fetchedAt: fees.fetchedAt(mint) },
    };
    if (ohlcvBody) sources.candles = fromCg(ohlcvPath, ohlcvParams, "Hourly candles for the last 7 days, for days to exit and sellable per day.");
    if (holdersBody) sources.holders = { ...fromCg(holdersPath, { holders: 20 }, tradesBody ? "Top 20 holders, with the pool's last day of trades for who is selling." : "Top 20 holders."), pool: tradesBody ? poolId || null : null };
    if (liqBody) sources.lp = fromCg(liqPath, { per_page: 50 }, "Liquidity adds and removes in the last hour.");
    const holders = holdersBody ? mapHolders(holdersBody) : [];
    const parts: MarketParts = {
      mint,
      meta,
      balanceTokens,
      pool,
      candles: ohlcvBody ? mapOhlcv(ohlcvBody) : [],
      holders,
      netChange: tradesBody ? holderNetFromTrades(tradesBody, mint, holders) : {},
      liquidity: liqBody ? mapLiquidity(liqBody, since) : null,
      quotes: null,
      impactSource: "paper-reserve",
      launch,
      trades: tradesBody ? mapTraderTrades(tradesBody) : null,
      transferFee,
      largestTradeH1Usd: tradesBody ? largestTradeUsd(tradesBody, since) : null,
      sources,
    };
    if (liveImpact && meta.decimals > 0 && balanceTokens > 0) {
      const sizes = [0.01, 0.1, 0.25, 1].map((f) => balanceTokens * f);
      const quotes = await jupiterQuotes({
        quoteUrl: deps.env.jupiterQuoteUrl,
        apiKey: deps.env.jupiterApiKey,
        mint,
        decimals: meta.decimals,
        sizes,
        fetch: deps.fetch,
      });
      if (quotes) {
        parts.quotes = quotes;
        parts.impactSource = "jupiter";
        sources.cashOut = {
          provider: "Jupiter",
          endpoint: `GET ${jupiterPath(deps.env.jupiterQuoteUrl)}`,
          pool: null,
          fetchedAt: new Date(now()).toISOString(),
          note: "Quotes for 1%, 10%, 25% and all of the position. Jupiter routes across pools, so there is no single pool.",
        };
      }
    }
    return { parts, row: assembleRow(parts) };
  }

  function jupiterPath(url: string): string {
    try {
      return new URL(url).pathname;
    } catch {
      return "Jupiter quote";
    }
  }

  function snapshotRun(id: string, wallet: string, rule: string, defaultsUsed: string[], mandate: Mandate, built: Built): RunRecord {
    const { hourlyUsd, assumed } = hourlyForPlan({ ...built.row, quoteRank: 0, exitRank: 0, harderThanQuote: false }, built.parts.candles);
    const volume = built.parts.pool
      ? volumeHour({ volumeH1Usd: built.parts.pool.volumeH1Usd, candles: built.parts.candles, trades: built.parts.trades ?? null, nowMs: now() })
      : null;
    let plan;
    try {
      plan = planWithCore({
        mandate,
        positionTokens: built.row.balanceTokens,
        priceUsd: built.row.priceUsd,
        impact: new ImpactCurve(quotesFor(built.parts), built.row.impactSource),
        hourlyUsd,
        now: new Date(now()).toISOString(),
        poolAddress: built.row.poolAddress ?? "",
        volume,
        tax: saleTax(built.parts),
      });
    } catch (err) {
      throw Object.assign(new Error(err instanceof Error ? err.message : "Could not price this exit"), { status: 422 });
    }
    const paper = mandate.mode === "judge";
    const tranches: TrancheState[] = plan.tranches.map((t) => ({ ...t, status: "pending", paper }));
    return {
      id,
      wallet,
      mode: mandate.mode,
      rule,
      defaultsUsed,
      mandate,
      row: { ...built.row, quoteRank: 0, exitRank: 0, harderThanQuote: false },
      quotes: quotesFor(built.parts),
      hourlyUsd,
      decimals: built.parts.meta.decimals,
      liquidity: liquidityOf(built.parts),
      volume,
      tranches,
      deadline: plan.deadline,
      shortfallTokens: plan.shortfallTokens,
      launch: built.parts.launch ?? null,
      ...(built.parts.launchCheck ? { launchCheck: built.parts.launchCheck } : {}),
      tax: saleTax(built.parts),
      createdAt: new Date(now()).toISOString(),
      acknowledgedHolder: false,
      killed: false,
      lastRefreshAt: new Date(now()).toISOString(),
      volumeAssumed: assumed,
    };
  }

  /**
   * Adds StonkFun's launch record to a token that is being shown, planned or sold. The book skips it:
   * it lists many tokens at once and StonkFun allows 60 calls a minute.
   */
  async function addLaunch(built: Built): Promise<Built> {
    if (!stonk) return built;
    const read = await stonk.launch(built.parts.mint);
    built.parts.launch = withStonkLaunch(built.parts.launch ?? null, read, built.parts.pool?.dex ?? "");
    built.parts.launchCheck = !read.known ? "unavailable" : read.launch ? "stonkfun" : "none";
    return built;
  }

  async function resolveBuilt(mint: string, mode: "judge" | "live", positionUsd: number | undefined, balanceTokens: number | undefined): Promise<{ built: Built; source: "coingecko" | "fixture" }> {
    const resolved = await resolveMarket(mint, mode, positionUsd, balanceTokens);
    if (resolved.source === "coingecko") await addLaunch(resolved.built);
    return resolved;
  }

  async function resolveMarket(mint: string, mode: "judge" | "live", positionUsd: number | undefined, balanceTokens: number | undefined): Promise<{ built: Built; source: "coingecko" | "fixture" }> {
    if (!cg.configured) {
      const parts = fixtureCatalog().find((p) => p.mint === mint);
      if (!parts) throw Object.assign(new Error("Set COINGECKO_API_KEY on the proxy. This sample portfolio only includes CALM, THIN and SLOW."), { status: 503 });
      return { built: { parts, row: assembleRow(parts) }, source: "fixture" };
    }
    let tokens = balanceTokens ?? 0;
    if (!(tokens > 0)) {
      const probe = await loadParts(mint, 1, false);
      const price = probe.row.priceUsd;
      if (!(price > 0)) throw Object.assign(new Error("CoinGecko has no pool price for this mint"), { status: 404 });
      // In judge mode a paper portfolio token keeps its paper size, so its token page, plan and
      // sign screen show the same $2,500 as Portfolio and Exit rank (the phone asks for $2,000).
      const paperUsd = mode === "judge" ? PAPER_BOOK.find((p) => p.mint === mint)?.positionUsd : undefined;
      tokens = (paperUsd ?? (positionUsd && positionUsd > 0 ? positionUsd : 2_000)) / price;
      probe.parts.balanceTokens = tokens;
      probe.row = assembleRow(probe.parts);
      if (mode === "live") {
        return { built: await loadParts(mint, tokens, true), source: "coingecko" };
      }
      return { built: probe, source: "coingecko" };
    }
    return { built: await loadParts(mint, tokens, mode === "live"), source: "coingecko" };
  }

  /**
   * Reads the market again when the last read is older than maxAgeMs, and keeps it on the run. Returns the run
   * as the checks should see it. Throws when CoinGecko does not answer; the caller decides what that means.
   */
  async function refreshMarket(run: RunRecord, maxAgeMs: number): Promise<RunRecord> {
    if (marketAgeMs(run, now()) <= maxAgeMs) return atMarket(run);
    billed.wallet = run.wallet;
    const { built } = await resolveMarket(run.mandate.tokenMint, run.mode, undefined, run.row.balanceTokens);
    if (!(built.row.priceUsd > 0)) throw Object.assign(new Error("CoinGecko has no price for this token right now."), { status: 503 });
    const { priceUsd, volumeH1Usd, holder, impactSource } = built.row;
    const market: RunMarket = {
      at: new Date(now()).toISOString(),
      row: { priceUsd, volumeH1Usd, holder, impactSource },
      quotes: quotesFor(built.parts),
      liquidity: liquidityOf(built.parts),
      volume: built.parts.pool
        ? volumeHour({ volumeH1Usd: built.parts.pool.volumeH1Usd, candles: built.parts.candles, trades: built.parts.trades ?? null, nowMs: now() })
        : null,
      tax: saleTax(built.parts),
    };
    deps.store.update((db) => {
      const r = db.runs.find((x) => x.id === run.id);
      if (r) r.market = market;
    });
    return atMarket({ ...run, market });
  }

  async function devnetHoldings(wallet: string): Promise<UnpricedHolding[]> {
    const chain = await readWalletTokens(deps.fetch, deps.env.devnetRpc, wallet);
    return chain.map((holding) =>
      unpriced(
        holding,
        holding.program === "native"
          ? "Devnet SOL. It pays the memo fee for each tranche and has no market value, so it is not in the Exit cost totals."
          : "Devnet token. CoinGecko prices mainnet mints, so this balance has no market data.",
      ),
    );
  }

  async function book(wallet: string, mode: "judge" | "live", cluster: string): Promise<Record<string, unknown>> {
    const budget = budgetView(deps.store, wallet, deps.env.dailyBudget, now());
    if (mode === "live" && cluster !== "mainnet") {
      throw Object.assign(new Error("A live portfolio reads mainnet balances. Jupiter has no devnet. Switch the wallet to mainnet, or stay in judge mode."), { status: 409 });
    }
    if (!cg.configured) {
      return {
        mode,
        bookKind: "fixture",
        label: "SAMPLE PORTFOLIO · NOT LIVE COINGECKO",
        note: "Sample numbers, not a live CoinGecko response. On devnet the wallet signs a memo, not a swap. Open CALM: its guards pass, then one tap signs and sends that memo. THIN is the guard example and will be blocked.",
        attribution: ATTRIBUTION,
        rows: fixtureRows(),
        unpriced: [],
        budget,
        fetchedAt: new Date(now()).toISOString(),
      };
    }
    if (mode === "judge") {
      const built: Built[] = [];
      const errors: string[] = [];
      for (const item of PAPER_BOOK) {
        try {
          const probe = await loadParts(item.mint, 1, false);
          const price = probe.row.priceUsd;
          if (!(price > 0)) throw new Error("no price");
          probe.parts.balanceTokens = item.positionUsd / price;
          if (probe.parts.meta.symbol === "?") probe.parts.meta.symbol = item.symbol;
          if (!probe.parts.meta.name || probe.parts.meta.name === "?") probe.parts.meta.name = item.name;
          probe.row = assembleRow(probe.parts);
          built.push(probe);
        } catch (err) {
          if (err instanceof Error && err.name === "BudgetError") throw err;
          errors.push(`${item.symbol}: ${err instanceof Error ? err.message : "failed"}`);
        }
      }
      if (!built.length) throw Object.assign(new Error(errors.join("; ") || "CoinGecko returned no tokens for the paper portfolio"), { status: 502 });
      return {
        mode,
        bookKind: "paper",
        label: "JUDGE MODE · DEVNET · PAPER PORTFOLIO",
        note: "Illustrative $2,500 positions against live CoinGecko pools. They are not in the devnet wallet. Fills are paper. The signature is a real devnet memo. Jupiter has no devnet, so impact is estimated from pool reserve.",
        attribution: ATTRIBUTION,
        rows: rankRows(built.map((b) => b.row)),
        unpriced: await devnetHoldings(wallet).catch(() => [] as UnpricedHolding[]),
        errors,
        budget: budgetView(deps.store, wallet, deps.env.dailyBudget, now()),
        fetchedAt: new Date(now()).toISOString(),
      };
    }
    const rpcUrl = cluster === "mainnet" ? deps.env.mainnetRpc : deps.env.devnetRpc;
    let holdings: ChainHolding[] = [];
    const errors: string[] = [];
    try {
      holdings = await readWalletTokens(deps.fetch, rpcUrl, wallet);
    } catch (err) {
      errors.push(err instanceof Error ? err.message : "Could not read token accounts");
      try {
        const balances = mapWalletBalances(await cg.get(`/onchain/wallets/${wallet}/balances`, { networks: "solana", per_page: 50, sort: "value_usd_desc" }, 60_000));
        holdings = balances.map((b) => ({ mint: b.mint, balance: b.balance, decimals: b.decimals, program: "spl" as const }));
      } catch (fallback) {
        if (fallback instanceof Error && fallback.name === "BudgetError") throw fallback;
        errors.push(fallback instanceof Error ? fallback.message : "CoinGecko wallet balances failed");
      }
    }
    const priced: Built[] = [];
    const quiet: UnpricedHolding[] = [];
    // Only the first 24 holdings are priced per refresh. Ordering them by raw token count
    // priced 1,000,000 worthless airdrop tokens and left the wallet's SOL "not loaded".
    // Price SOL first, then the most valuable holdings, then fall back to token count.
    const valueByMint = new Map<string, number>();
    try {
      const valued = mapWalletBalances(await cg.get(`/onchain/wallets/${wallet}/balances`, { networks: "solana", per_page: 50, sort: "value_usd_desc" }, 60_000));
      for (const v of valued) if (v.valueUsd !== null && v.valueUsd > 0) valueByMint.set(v.mint, v.valueUsd);
    } catch (err) {
      if (err instanceof Error && err.name === "BudgetError") throw err;
    }
    const valueOf = (h: ChainHolding) => (h.program === "native" ? Number.POSITIVE_INFINITY : (valueByMint.get(h.mint) ?? -1));
    const ordered = [...holdings].sort((a, b) => valueOf(b) - valueOf(a) || b.balance - a.balance);
    for (const [index, holding] of ordered.entries()) {
      if (index >= 24) {
        quiet.push(unpriced(holding, "Not loaded in this refresh. Open the token to fetch it."));
        continue;
      }
      try {
        const built = await loadParts(holding.mint, holding.balance, true);
        if (holding.program === "native") {
          built.parts.meta.symbol = "SOL";
          built.parts.meta.name = "Solana";
          built.row = assembleRow(built.parts);
        } else if (holding.mint === "So11111111111111111111111111111111111111112") {
          built.parts.meta.symbol = "WSOL";
          built.parts.meta.name = "Wrapped SOL";
          built.row = assembleRow(built.parts);
        }
        priced.push(built);
      } catch (err) {
        if (err instanceof Error && err.name === "BudgetError") throw err;
        if (err instanceof Error && err.name === "NoMarketData") {
          quiet.push(unpriced(holding, "No market data"));
          continue;
        }
        errors.push(`${holding.mint.slice(0, 4)}: ${err instanceof Error ? err.message : "failed"}`);
        quiet.push(unpriced(holding, "Could not load market data"));
      }
    }
    return {
      mode,
      bookKind: "wallet",
      label: "MAINNET WALLET",
      note: "Every SPL and Token-2022 account in the wallet, plus SOL. Listed coins use the CoinGecko platform map. Everything else uses on-chain pools. A mint with neither is shown as no market data, not as a zero.",
      attribution: ATTRIBUTION,
      rows: rankRows(priced.map((b) => b.row)),
      unpriced: quiet,
      errors,
      budget: budgetView(deps.store, wallet, deps.env.dailyBudget, now()),
      fetchedAt: new Date(now()).toISOString(),
    };
  }

  /** One page of CoinGecko's ranked Solana tokens, without coins that stand for something else. */
  async function rankedTokens(page: number) {
    const body = await cg.get(TOP_PATH, { ...TOP_PARAMS, per_page: ALL_PER_PAGE, page }, TOP_TTL);
    const mints = await coins.mintsById(async () => indexSolanaPlatforms(await cg.get("/coins/list", { include_platform: "true" }, 24 * 60 * 60_000)));
    // A category that fails to load only lets its coins through; the list still serves.
    const skipLists = await Promise.allSettled(TOP_SKIP_CATEGORIES.map((c) => cg.get(TOP_PATH, topSkipParams(c), TOP_SKIP_TTL)));
    const skip = coinIds(skipLists.map((r) => (r.status === "fulfilled" ? r.value : null)));
    return { rows: mapTop(body, mints, skip), more: Array.isArray(body) && body.length >= ALL_PER_PAGE && page < ALL_MAX_PAGE };
  }

  /**
   * Candles for the token page's price chart, from the token's main pool. The pool is looked up at
   * most every ten minutes, so a chart left open costs one CoinGecko call a minute, shared by everyone.
   */
  async function priceChart(mint: string, interval: ChartInterval) {
    const feed = CHART_FEEDS[interval];
    const unit = { minute: 60, hour: 3600, day: 86_400 }[feed.timeframe];
    const seconds = unit * feed.aggregate * feed.group;
    // One extra group, so the oldest candle drawn is never built from half its parts.
    const limit = feed.period ? DAYS_PER_PAGE : (CHART_CANDLES + 1) * feed.group;
    const size = feed.period ?? seconds;
    const shape = (list: Candle[]) => (feed.group > 1 || feed.period ? groupCandles(list, size) : list).slice(-CHART_CANDLES);
    if (!cg.configured) {
      const parts = fixtureCatalog().find((p) => p.mint === mint);
      // The samples hold hourly candles only.
      const candles = seconds >= 3600 ? groupCandles(parts?.candles ?? [], size).slice(-CHART_CANDLES) : [];
      return { source: "fixture" as const, pool: null, candles, fetchedAt: new Date(now()).toISOString() };
    }
    const poolsBody = await softGet(`/onchain/networks/solana/tokens/${mint}/pools`, { page: 1 }, 10 * 60_000);
    const address = poolsBody ? (mapPools(poolsBody, mint)[0]?.address ?? "") : "";
    if (!BASE58.test(address)) return { source: "coingecko" as const, pool: null, candles: [], fetchedAt: new Date(now()).toISOString() };
    const path = `/onchain/networks/solana/pools/${address}/ohlcv/${feed.timeframe}`;
    const params = { aggregate: feed.aggregate, limit, currency: "usd", token: mint, include_empty_intervals: "true" };
    const body = await softGet(path, params, 60_000);
    return { source: "coingecko" as const, pool: address, candles: body ? shape([...(await olderCandles(path, params, mapOhlcv(body), feed.pages ?? 1)), ...mapOhlcv(body)]) : [], fetchedAt: cg.fetchedAt(path, params) ?? new Date(now()).toISOString() };
  }

  /**
   * The pages before the newest one, oldest first, for candle sizes that need more than six months.
   * Past days do not change, so they are kept for a day. A page that fails ends the history there.
   */
  async function olderCandles(path: string, params: Record<string, string | number>, newest: Candle[], pages: number): Promise<Candle[]> {
    const older: Candle[] = [];
    let page = newest;
    for (let n = 1; n < pages && page.length >= DAYS_PER_PAGE; n++) {
      try {
        page = mapOhlcv(await cg.get(path, { ...params, before_timestamp: page[0]![0] - 1 }, 24 * 60 * 60_000));
      } catch (err) {
        if (err instanceof CoinGeckoError || (err instanceof Error && err.name === "BudgetError")) break;
        throw err;
      }
      older.unshift(...page);
    }
    return older;
  }

  async function handle(req: Request): Promise<Response> {
    if (req.method === "OPTIONS") return json({ ok: true });
    const url = new URL(req.url);
    try {
      billed.wallet = url.searchParams.get("wallet") ?? "";
      if (req.method === "GET" && url.pathname === "/health") {
        return json({ ok: true, coingecko: cg.configured ? "configured" : "missing-key", attribution: ATTRIBUTION });
      }
      if (req.method === "GET" && url.pathname === "/v1/trending") {
        if (!cg.configured) {
          return json({ attribution: ATTRIBUTION, source: "fixture", ttlMs: TRENDING_TTL, rows: [], note: "Trending pools need COINGECKO_API_KEY on the proxy." });
        }
        const body = await cg.get(TRENDING_PATH, { include: "base_token", page: 1 }, TRENDING_TTL);
        return json({ attribution: ATTRIBUTION, source: "coingecko", ttlMs: TRENDING_TTL, rows: mapTrending(body) });
      }
      if (req.method === "GET" && url.pathname === "/v1/top") {
        if (!cg.configured) {
          return json({ attribution: ATTRIBUTION, source: "fixture", ttlMs: TOP_TTL, rows: [], note: "Top tokens need COINGECKO_API_KEY on the proxy." });
        }
        return json({ attribution: ATTRIBUTION, source: "coingecko", ttlMs: TOP_TTL, rows: (await rankedTokens(1)).rows });
      }
      if (req.method === "GET" && url.pathname === "/v1/all") {
        const page = Number(url.searchParams.get("page") ?? 1);
        if (!Number.isInteger(page) || page < 1 || page > ALL_MAX_PAGE) return fail(400, `Page must be a whole number from 1 to ${ALL_MAX_PAGE}`);
        if (!cg.configured) {
          return json({ attribution: ATTRIBUTION, source: "fixture", ttlMs: TOP_TTL, page, more: false, rows: [], note: "The token list needs COINGECKO_API_KEY on the proxy." });
        }
        return json({ attribution: ATTRIBUTION, source: "coingecko", ttlMs: TOP_TTL, page, ...(await rankedTokens(page)) });
      }
      if (req.method === "GET" && url.pathname === "/v1/search") {
        const q = (url.searchParams.get("q") ?? "").trim().slice(0, 64);
        if (q.length < 2) return fail(400, "Type at least two letters of a name or symbol, or paste an address");
        if (!cg.configured) {
          return json({ attribution: ATTRIBUTION, source: "fixture", ttlMs: SEARCH_TTL, rows: [], note: "Search needs COINGECKO_API_KEY on the proxy." });
        }
        // An address keeps its case, which is part of it. A name does not, so two phones share one answer.
        const query = BASE58.test(q) ? q : q.toLowerCase();
        const body = await cg.get(SEARCH_PATH, { query, network: "solana", include: "base_token", page: 1 }, SEARCH_TTL);
        return json({ attribution: ATTRIBUTION, source: "coingecko", ttlMs: SEARCH_TTL, rows: mapSearch(body) });
      }
      if (req.method === "GET" && url.pathname === "/v1/budget") {
        return json({ ...budgetView(deps.store, billed.wallet, deps.env.dailyBudget, now()), attribution: ATTRIBUTION });
      }
      if (req.method === "GET" && url.pathname === "/v1/book") {
        const wallet = requireWallet(billed.wallet);
        const mode = url.searchParams.get("mode") === "live" ? "live" : "judge";
        const cluster = url.searchParams.get("cluster") === "mainnet" ? "mainnet" : "devnet";
        return json(await book(wallet, mode, cluster));
      }
      if (req.method === "GET" && url.pathname === "/v1/resolve") {
        // Wallet or mint, for Scan and wallet lookup. Reads one account on mainnet; no CoinGecko call.
        const address = addressFromText(url.searchParams.get("address") ?? "");
        if (!address) throw Object.assign(new Error("That is not a Solana wallet or token address."), { status: 400 });
        return json({ address, kind: await resolveAddress(deps.fetch, deps.env.mainnetRpc, address) });
      }
      const chartPath = req.method === "GET" ? url.pathname.match(/^\/v1\/tokens\/([^/]+)\/chart$/) : null;
      if (chartPath) {
        const mint = decodeURIComponent(chartPath[1]!);
        if (!BASE58.test(mint) && !fixtureCatalog().some((p) => p.mint === mint)) return fail(400, "That is not a mint address");
        const asked = url.searchParams.get("interval") ?? "15m";
        const interval = CHART_INTERVALS.find((i) => i === asked);
        if (!interval) return fail(400, `Interval must be one of ${CHART_INTERVALS.join(", ")}`);
        return json({ attribution: ATTRIBUTION, interval, ...(await priceChart(mint, interval)) });
      }
      if (req.method === "GET" && url.pathname.startsWith("/v1/tokens/")) {
        const mint = decodeURIComponent(url.pathname.slice("/v1/tokens/".length));
        if (!BASE58.test(mint) && !fixtureCatalog().some((p) => p.mint === mint)) return fail(400, "That is not a mint address");
        const mode = url.searchParams.get("mode") === "live" ? "live" : "judge";
        const positionUsd = Number(url.searchParams.get("positionUsd") ?? 2000);
        let built: Built;
        let source: "coingecko" | "fixture";
        try {
          const resolved = await resolveBuilt(mint, mode, positionUsd, undefined);
          built = resolved.built;
          source = resolved.source;
        } catch (err) {
          if (err instanceof Error && err.name === "NoMarketData") {
            return json({
              source: "coingecko",
              attribution: ATTRIBUTION,
              label: "NO MARKET DATA",
              priced: false,
              reason: "No listed coin and no on-chain pool for this mint. Nothing here is a price.",
              mint,
              fetchedAt: new Date(now()).toISOString(),
            });
          }
          throw err;
        }
        const [row] = rankRows([built.row]);
        return json({
          source,
          attribution: ATTRIBUTION,
          label: source === "fixture" ? "SAMPLE · NOT LIVE COINGECKO" : mode === "judge" ? "JUDGE MODE · PAPER IMPACT" : "LIVE",
          row,
          decimals: built.parts.meta.decimals,
          security: {
            mintAuthority: built.parts.meta.mintAuthority,
            freezeAuthority: built.parts.meta.freezeAuthority,
            honeypot: built.parts.meta.honeypot,
          },
          launch: built.parts.launch ?? null,
          largestTradeUsd: built.parts.largestTradeH1Usd ?? null,
          budget: budgetView(deps.store, billed.wallet, deps.env.dailyBudget, now()),
          fetchedAt: new Date(now()).toISOString(),
        });
      }
      if (req.method === "POST" && url.pathname === "/v1/devnet/drip") {
        const body = await readBody(req);
        const wallet = requireWallet(String(body.wallet ?? ""));
        const drip = deps.drip;
        if (!drip) return fail(503, "The devnet drip is not set up on this server. Request 1 SOL at https://faucet.solana.com instead.");
        const t = now();
        const day = new Date(t).toISOString().slice(0, 10);
        if (dripDay.day !== day) Object.assign(dripDay, { day, sent: 0, checks: 0 });
        const last = drips.get(wallet);
        if (last !== undefined && t - last < 24 * 3_600_000) {
          return fail(429, "This wallet already asked for a devnet drip in the last 24 hours.");
        }
        // Each request reaches the RPC, so the day also caps balance checks, not only sends.
        if (dripDay.sent >= deps.env.dripDailyCap || dripDay.checks >= deps.env.dripDailyCap * 10) {
          return fail(429, "Today's devnet drips are used up. Request 1 SOL at https://faucet.solana.com instead.");
        }
        // Reserve before any await, so parallel requests cannot all pass the limits at once.
        drips.set(wallet, t);
        dripDay.checks += 1;
        dripDay.sent += 1;
        let sent = false;
        try {
          const held = await drip.balance(wallet);
          if (held >= ENOUGH_LAMPORTS) {
            return json({ wallet, sent: false, lamports: held.toString(), reason: "This wallet already holds enough devnet SOL to sign a memo." });
          }
          if ((await drip.balance(drip.faucet)) < DRIP_LAMPORTS + 5_000n) {
            drips.delete(wallet);
            return fail(503, `The devnet drip wallet ${drip.faucet} is empty. Request 1 SOL at https://faucet.solana.com instead.`);
          }
          const signature = await drip.send(wallet, DRIP_LAMPORTS);
          sent = true;
          return json({ wallet, sent: true, lamports: DRIP_LAMPORTS.toString(), signature, faucet: drip.faucet });
        } catch (err) {
          // A failed RPC call should not lock the judge out for a day.
          drips.delete(wallet);
          throw err;
        } finally {
          if (!sent) dripDay.sent -= 1;
        }
      }
      if (req.method === "POST" && url.pathname === "/v1/genesis/challenge") {
        const body = await readBody(req);
        const wallet = requireWallet(body.wallet);
        const nonce = crypto.randomUUID();
        const message = `Steward\nGenesis perk\nwallet: ${wallet}\nnonce: ${nonce}`;
        deps.store.update((db) => {
          db.nonces.push({ nonce, wallet, message, expires: now() + 10 * 60_000, used: false });
        });
        return json({ nonce, message });
      }
      if (req.method === "POST" && url.pathname === "/v1/genesis/verify") {
        const body = await readBody(req);
        const found = deps.store.read().nonces.find((n) => n.nonce === body.nonce);
        if (!found || found.used || found.expires < now()) return fail(400, "That challenge expired. Ask for a new one.");
        if (!verifyWalletMessage(found.wallet, found.message, String(body.signatureBase64 ?? ""))) return fail(401, "The wallet signature does not match the challenge.");
        deps.store.update((db) => {
          const n = db.nonces.find((x) => x.nonce === found.nonce);
          if (n) n.used = true;
        });
        const check = deps.genesis ?? ((wallet: string) => import("./genesis").then((m) => m.checkGenesis(wallet, deps.env.mainnetRpc)));
        const result = await check(found.wallet);
        if (result.holds) {
          deps.store.update((db) => {
            db.perks = db.perks.filter((p) => p.wallet !== found.wallet);
            db.perks.push({ wallet: found.wallet, mints: result.mints, until: now() + 24 * 3_600_000 });
          });
        }
        return json({
          wallet: found.wallet,
          perk: result.holds,
          mints: result.mints,
          reason: result.holds ? "Seeker Genesis Token verified on mainnet. This wallet skips the shared daily CoinGecko budget for 24 hours." : result.reason ?? "No Seeker Genesis Token on this wallet. Mainnet only. Devnet and the Fake Wallet keep the shared budget.",
          budget: budgetView(deps.store, found.wallet, deps.env.dailyBudget, now()),
        });
      }
      if (req.method === "POST" && url.pathname === "/v1/plan" || req.method === "POST" && url.pathname === "/v1/runs") {
        const body = await readBody(req);
        billed.wallet = String(body.wallet ?? "");
        const wallet = requireWallet(billed.wallet);
        const mint = String(body.mint ?? "");
        const mode = body.mode === "live" ? "live" : "judge";
        const cluster = body.cluster === "mainnet" ? "mainnet" : "devnet";
        if (mode === "live" && cluster !== "mainnet") return fail(409, "Live mode signs a Jupiter swap, and Jupiter has no devnet. Use judge mode on devnet, or switch the wallet to mainnet.");
        const holdings: HoldingRef[] = Array.isArray(body.holdings) ? body.holdings : [];
        const positionUsd = Number(body.positionUsd) || undefined;
        const balanceTokens = Number(body.balanceTokens) || undefined;
        let parsed = parseRule(String(body.rule ?? ""), { holdings, selectedMint: mint || null, mode });
        let early: Awaited<ReturnType<typeof resolveBuilt>> | null = null;
        // "Take profit at 2x" needs the price now. The phone does not send it, so read it once and parse again.
        if (parsed.kind === "question" && parsed.question === TAKE_PROFIT_QUESTION && mint) {
          early = await resolveBuilt(mint, mode, positionUsd, balanceTokens);
          const priced = { symbol: early.built.row.symbol, mint, priceUsd: early.built.row.priceUsd };
          parsed = parseRule(String(body.rule ?? ""), { holdings: [...holdings, priced], selectedMint: mint, mode });
        }
        if (parsed.kind === "question") return json({ kind: "question", question: parsed.question, attribution: ATTRIBUTION });
        const { built, source } = early && parsed.mandate.tokenMint === mint ? early : await resolveBuilt(parsed.mandate.tokenMint, mode, positionUsd, balanceTokens);
        if (url.pathname === "/v1/plan") {
          const draft = snapshotRun("draft", wallet, String(body.rule ?? ""), parsed.defaultsUsed, parsed.mandate, built);
          return json({ kind: "plan", source, attribution: ATTRIBUTION, run: publicRun(draft), budget: budgetView(deps.store, wallet, deps.env.dailyBudget, now()) });
        }
        const id = crypto.randomUUID();
        const run = snapshotRun(id, wallet, String(body.rule ?? ""), parsed.defaultsUsed, parsed.mandate, built);
        if (parsed.mandate.trigger) {
          // Armed: nothing is due until the trigger fires. The exit is planned again at that moment.
          run.watch = armWatch(parsed.mandate.trigger, built.row.priceUsd, now());
          run.tranches = [];
          run.deadline = run.watch.endsAt;
        }
        appendEvent(run, "mandate_confirmed", { mandate: coreMandate(run.mandate), ruleText: run.rule, wallet }, run.createdAt);
        if (!parsed.mandate.trigger) appendEvent(run, "plan_created", planPayload(run), run.createdAt);
        deps.store.update((db) => {
          db.runs.unshift(run);
        });
        return json({ kind: "run", source, attribution: ATTRIBUTION, run: publicRun(run) }, 201);
      }
      const tranche = url.pathname.match(/^\/v1\/runs\/([^/]+)\/tranches\/(\d+)\/(check|record)$/);
      if (tranche && req.method === "POST") {
        const id = tranche[1]!;
        const index = Number(tranche[2]);
        const action = tranche[3];
        const body = await readBody(req);
        const run = deps.store.read().runs.find((r) => r.id === id);
        if (!run) return fail(404, "No exit with that id");
        const item = run.tranches.find((t) => t.index === index);
        if (!item) return fail(404, "No tranche with that index");
        // A signed sale is over. Checking it again would hand the wallet the same sale twice.
        if (action === "check" && item.status === "signed") return fail(409, "This sale is already signed");
        // The plan put this sale in a later hour on purpose. It can be checked and signed from that time, not before.
        if (action === "check" && Date.parse(item.at) > now()) {
          return fail(409, `Tranche ${index + 1} is planned for ${item.at.slice(0, 10)} ${item.at.slice(11, 16)} UTC. It can be signed from then.`);
        }
        if (body.acknowledgeHolder) {
          deps.store.update((db) => {
            const r = db.runs.find((x) => x.id === id);
            if (r && !r.acknowledgedHolder) appendEvent(r, "run_control", { action: "ack_alarm" }, new Date(now()).toISOString());
            if (r) r.acknowledgedHolder = true;
          });
        }
        const stored = deps.store.read().runs.find((r) => r.id === id)!;
        let current = atMarket(stored);
        if (action === "check" && !stored.killed) {
          try {
            current = await refreshMarket(stored, CHECK_MAX_AGE_MS);
          } catch (err) {
            // A real sale needs a market that was just read. A paper one goes on with the last read, which costs nothing.
            if (stored.mode === "live") {
              return fail(503, `Steward could not read the market just now, so this sale was not checked or sent. Try again in a minute. (${err instanceof Error ? err.message : "read failed"})`);
            }
          }
        }
        const planned = current.tranches.find((t) => t.index === index)!;
        let currentTranche = planned;
        if (action === "check") {
          // The user may sign less than planned, never more. The size was on the button, and every check runs at it.
          const asked = body.sizeTokens === undefined ? null : Number(body.sizeTokens);
          const part = asked !== null && asked !== planned.sizeTokens;
          if (part) {
            if (!(asked > 0) || asked > planned.sizeTokens) return fail(400, "A sale can be made smaller than planned, not larger");
            const impact = impactNow(current, asked).impact;
            currentTranche = {
              ...planned,
              sizeTokens: asked,
              expectedOutUsd: paperOutUsd(current, asked) ?? planned.expectedOutUsd * (asked / planned.sizeTokens),
              expectedImpactBps: impact ?? planned.expectedImpactBps,
            };
          }
          let fresh = impactNow(current, currentTranche.sizeTokens);
          let paper = current.mode === "judge" || current.row.impactSource !== "jupiter";
          if (current.mode === "live") {
            const sizes = [Math.max(currentTranche.sizeTokens * 0.01, currentTranche.sizeTokens / 100), currentTranche.sizeTokens];
            const quotes = await jupiterQuotes({
              quoteUrl: deps.env.jupiterQuoteUrl,
              apiKey: deps.env.jupiterApiKey,
              mint: current.mandate.tokenMint,
              decimals: current.decimals,
              sizes,
              fetch: deps.fetch,
            }).catch(() => null);
            if (quotes && quotes.length) {
              try {
                const curve = new ImpactCurve(quotes, "jupiter");
                fresh = { probe: curve.refPriceUsd, impact: curve.impactAt(currentTranche.sizeTokens) };
                paper = false;
              } catch {
                fresh = { probe: null, impact: null };
                paper = false;
              }
            } else {
              fresh = { probe: null, impact: null };
              paper = false;
            }
          }
          const context = guardContext(current, currentTranche, new Date(now()).toISOString(), fresh);
          // A smaller sale shares the hour with what this exit already sold in it.
          if (part) context.trancheUsd += soldLastHourUsd(current, now());
          const outcome = runChecks(context, paper, launchCheckFor(current));
          if (!outcome.pass) {
            const fit = fitFor(current, planned, now());
            deps.store.update((db) => {
              const r = db.runs.find((x) => x.id === id);
              const t = r?.tranches.find((x) => x.index === index);
              if (t) delete t.cleared;
              if (r) appendEvent(r, "guard_blocked", blockedPayload(index, outcome), new Date(now()).toISOString());
              if (t && t.status === "pending") {
                t.status = endsSale(outcome.reason) ? "blocked" : "pending";
                t.blockReason = outcome.reason;
              }
            });
            return json({ attribution: ATTRIBUTION, outcome, sign: null, fit });
          }
          const paperOut = current.mode === "judge" ? paperOutUsd(current, currentTranche.sizeTokens) : null;
          if (paperOut !== null) keepOut(id, index, paperOut);
          logEvent(id, "tranche_sent", { trancheIndex: index, sizeTokens: currentTranche.sizeTokens, expectedImpactBps: currentTranche.expectedImpactBps, guardTrail: outcome.trail, ...(part ? { plannedTokens: planned.sizeTokens } : {}) });
          const cleared = { sizeTokens: currentTranche.sizeTokens, expectedOutUsd: currentTranche.expectedOutUsd, expectedImpactBps: currentTranche.expectedImpactBps };
          // A pending tranche that passes now (a cooldown that ran out, an acknowledged alarm) drops its old reason.
          if (currentTranche.status === "pending" && currentTranche.blockReason) {
            deps.store.update((db) => {
              const t = db.runs.find((r) => r.id === id)?.tranches.find((x) => x.index === index);
              if (t && t.status === "pending") delete t.blockReason;
            });
          }
          if (current.mode === "judge") {
            keepCleared(id, index, cleared);
            const memo = `Steward|judge|${current.row.symbol}|t${index}|${currentTranche.sizeTokens.toFixed(4)}|paper`;
            return json({
              attribution: ATTRIBUTION,
              outcome,
              sign: { kind: "devnet-memo", cluster: "devnet", memo, note: "Paper fill. Jupiter has no devnet. Sign this memo on devnet with Mobile Wallet Adapter." },
            });
          }
          const swap = await jupiterSwap({
            quoteUrl: deps.env.jupiterQuoteUrl,
            swapUrl: deps.env.jupiterSwapUrl,
            apiKey: deps.env.jupiterApiKey,
            mint: current.mandate.tokenMint,
            decimals: current.decimals,
            tokens: currentTranche.sizeTokens,
            user: current.wallet,
            fetch: deps.fetch,
          });
          if (!swap) return fail(502, "Jupiter did not build a swap. Live swaps are mainnet-only.");
          keepOut(id, index, swap.outUsd);
          keepCleared(id, index, cleared);
          return json({ attribution: ATTRIBUTION, outcome, sign: { kind: "jupiter-swap", cluster: "mainnet", transaction: swap.transaction, outUsd: swap.outUsd } });
        }
        const signature = String(body.signature ?? "");
        if (!/^[1-9A-HJ-NP-Za-km-z]{32,128}$/.test(signature)) return fail(400, "Missing devnet or mainnet signature");
        // The phone asks again when the first answer was lost on the way. That sale is already in the log.
        if (planned.status === "signed" && planned.signature === signature) {
          return json({ attribution: ATTRIBUTION, outcome: { pass: true, trail: [] }, recorded: true, rest: null, run: publicRun(stored) });
        }
        // The wallet signed the sale that passed its checks. It is recorded as that sale even if the market moved since:
        // refusing would leave a sale that happened as pending, and it could be signed again.
        const passed = planned.status === "signed" ? null : (planned.cleared ?? null);
        if (passed) currentTranche = { ...planned, ...passed };
        const fresh = impactNow(current, currentTranche.sizeTokens);
        const outcome: GuardOutcome = passed
          ? { pass: true, trail: [] }
          : runChecks(guardContext(current, currentTranche, new Date(now()).toISOString(), fresh), current.mode === "judge", launchCheckFor(current));
        if (!outcome.pass) return json({ attribution: ATTRIBUTION, outcome, recorded: false }, 409);
        const filledAt = now();
        const fill = { tokensSold: currentTranche.sizeTokens, usdReceived: currentTranche.checkedOutUsd ?? currentTranche.expectedOutUsd };
        const score = currentTranche.status === "signed" ? null : await scoreRun(current, fill, filledAt);
        let rest: { sizeTokens: number; at: string | null; index: number | null } | null = null;
        deps.store.update((db) => {
          const r = db.runs.find((x) => x.id === id);
          const t = r?.tranches.find((x) => x.index === index);
          if (!r || !t) return;
          // A tranche fills once. A repeated record changes the signature, not the log.
          if (t.status !== "signed" && score) {
            const iso = new Date(filledAt).toISOString();
            const left = t.sizeTokens - currentTranche.sizeTokens;
            if (left > 0) {
              // Only the part that fits was signed. The rest waits for an hour of its own, or stays in the wallet.
              const share = left / t.sizeTokens;
              const at = t.expectedOutUsd * share >= MIN_USD ? slotForRest(r, index, filledAt) : null;
              rest = { sizeTokens: left, at, index: at ? Math.max(...r.tranches.map((x) => x.index)) + 1 : null };
              if (at) {
                r.tranches.push({ index: rest.index!, at, sizeTokens: left, expectedImpactBps: Math.round(t.expectedImpactBps * share), expectedOutUsd: t.expectedOutUsd * share, poolAddress: t.poolAddress, status: "pending", paper: t.paper });
              } else {
                r.shortfallTokens = (r.shortfallTokens ?? 0) + left;
              }
              t.sizeTokens = currentTranche.sizeTokens;
              t.expectedOutUsd = currentTranche.expectedOutUsd;
              t.expectedImpactBps = currentTranche.expectedImpactBps;
            }
            delete t.blockReason;
            delete t.cleared;
            appendEvent(r, "fill_recorded", {
              trancheIndex: index,
              mode: current.mode === "judge" ? "paper" : "live",
              tokensSold: fill.tokensSold,
              usdReceived: fill.usdReceived,
              fillPriceUsd: fill.tokensSold > 0 ? fill.usdReceived / fill.tokensSold : 0,
              expectedImpactBps: currentTranche.expectedImpactBps,
              realizedImpactBps: null,
              benchmark: score.benchmark,
              scoreNote: score.note,
              signature,
              values: [],
              ...(rest ? { rest } : {}),
            }, iso);
            const done = r.tranches.every((x) => x.index === index || x.status === "signed");
            if (done) {
              const signed = r.tranches.filter((x) => x.index !== index && x.status === "signed");
              appendEvent(r, "run_finished", {
                soldTokens: signed.reduce((a, x) => a + x.sizeTokens, fill.tokensSold),
                proceedsUsd: signed.reduce((a, x) => a + (x.checkedOutUsd ?? x.expectedOutUsd), fill.usdReceived),
                reason: current.mode === "judge" ? "every planned sale was signed, filled on paper" : "every planned sale was signed",
              }, iso);
            }
          }
          t.status = "signed";
          t.signature = signature;
          t.paper = current.mode === "judge";
          if (current.mode === "judge") t.paperFillUsd = fill.usdReceived;
        });
        const saved = deps.store.read().runs.find((r) => r.id === id)!;
        return json({ attribution: ATTRIBUTION, outcome, recorded: true, rest, run: publicRun(saved) });
      }
      if (req.method === "GET" && url.pathname === "/v1/runs") {
        const wallet = requireWallet(billed.wallet);
        return json({ attribution: ATTRIBUTION, runs: deps.store.read().runs.filter((r) => r.wallet === wallet).map(publicRun) });
      }
      const fillsPath = url.pathname.match(/^\/v1\/runs\/([^/]+)\/fills$/);
      if (req.method === "GET" && fillsPath) {
        const run = deps.store.read().runs.find((r) => r.id === fillsPath[1]);
        if (!run) return fail(404, "No exit with that id");
        return json({ attribution: ATTRIBUTION, runId: run.id, symbol: run.row.symbol, ...runFills(run) });
      }
      const advicePath = url.pathname.match(/^\/v1\/runs\/([^/]+)\/advice$/);
      if (req.method === "GET" && advicePath) {
        const run = deps.store.read().runs.find((r) => r.id === advicePath[1]);
        if (!run) return fail(404, "No exit with that id");
        // Nothing waiting to be signed needs no market read.
        if (!adviceFor(run, run.row, now())) return json({ attribution: ATTRIBUTION, advice: null });
        billed.wallet = run.wallet;
        // Judge mode here only skips the Jupiter quote, which the rules do not use.
        const { built, source } = await resolveMarket(run.mandate.tokenMint, "judge", undefined, run.row.balanceTokens);
        const advice = adviceFor(run, built.row, now());
        const next = run.tranches.find((t) => t.index === advice?.trancheIndex);
        const view = atMarket(run);
        const { priceUsd, volumeH1Usd, holder } = built.row;
        const fit = next && Date.parse(next.at) <= now() ? fitFor({ ...view, row: { ...view.row, priceUsd, volumeH1Usd, holder } }, next, now()) : null;
        return json({ attribution: ATTRIBUTION, source, advice: advice && fit ? { ...advice, fit } : advice });
      }
      const replay = url.pathname.match(/^\/v1\/runs\/([^/]+)\/replay$/);
      if (req.method === "GET" && replay) {
        const run = deps.store.read().runs.find((r) => r.id === replay[1]);
        if (!run) return fail(404, "No exit with that id");
        return json({ attribution: ATTRIBUTION, runId: run.id, mode: run.mode, symbol: run.row.symbol, execution: executionView(run), ...phoneReplay(run) });
      }
      if (req.method === "GET" && url.pathname.startsWith("/v1/runs/")) {
        const id = url.pathname.slice("/v1/runs/".length);
        const run = deps.store.read().runs.find((r) => r.id === id);
        if (!run) return fail(404, "No exit with that id");
        return json({ attribution: ATTRIBUTION, run: publicRun(run) });
      }
      if (req.method === "POST" && url.pathname.endsWith("/kill") && url.pathname.startsWith("/v1/runs/")) {
        const id = url.pathname.slice("/v1/runs/".length, -"/kill".length);
        let found = false;
        deps.store.update((db) => {
          const run = db.runs.find((r) => r.id === id);
          if (run) {
            if (!run.killed) appendEvent(run, "run_control", { action: "kill" }, new Date(now()).toISOString());
            run.killed = true;
            found = true;
          }
        });
        if (!found) return fail(404, "No exit with that id");
        return json({ ok: true });
      }
      if (req.method === "GET" && url.pathname === "/v1/alerts") {
        const wallet = requireWallet(billed.wallet);
        return json({ alerts: deps.store.read().alerts.filter((a) => a.wallet === wallet) });
      }
      if (req.method === "GET" && url.pathname === "/v1/watch") {
        const mints = (url.searchParams.get("mints") ?? "").split(",").filter((mint) => BASE58.test(mint) || fixtureCatalog().some((item) => item.mint === mint));
        if (!mints.length) return fail(400, "Pass mints as a comma-separated list");
        const rows = await watchRows(cg, mints);
        return json({ attribution: ATTRIBUTION, ttlMs: 15 * 60_000, rows });
      }
      if (req.method === "GET" && url.pathname === "/v1/price-on") {
        const mint = url.searchParams.get("mint") ?? "";
        const date = url.searchParams.get("date") ?? "";
        if (!/^\d{2}-\d{2}-\d{4}$/.test(date)) return fail(400, "Date must be dd-mm-yyyy");
        if (!cg.configured) return fail(503, "Set COINGECKO_API_KEY on the proxy to look up a historical price.");
        if (!BASE58.test(mint)) return fail(400, "That is not a mint address");
        const id = await coins.coinId(mint, async () => indexSolanaPlatforms(await cg.get("/coins/list", { include_platform: "true" }, 24 * 60 * 60_000)));
        if (!id) return json({ priced: false, reason: "CoinGecko has no coin id for this mint, so there is no historical price.", mint, date });
        const body = await cg.get(`/coins/${id}/history`, { date, localization: "false" }, 24 * 60 * 60_000);
        const usd = Number((body as { market_data?: { current_price?: { usd?: number } } })?.market_data?.current_price?.usd);
        if (!(usd > 0)) return json({ priced: false, reason: "CoinGecko returned no USD price for that date.", mint, date });
        return json({ priced: true, mint, date, priceUsd: usd, coinId: id, attribution: ATTRIBUTION });
      }
      if (req.method === "POST" && url.pathname === "/v1/sell-chunk") {
        const body = await readBody(req);
        const wallet = requireWallet(String(body.wallet ?? ""));
        const mint = String(body.mint ?? "");
        const symbol = String(body.symbol ?? "TOKEN").slice(0, 16);
        const tokens = Number(body.tokens);
        const index = Number(body.chunkIndex ?? 0);
        const mode = body.mode === "live" ? "live" : "judge";
        const cluster = body.cluster === "mainnet" ? "mainnet" : "devnet";
        if (!(tokens > 0)) return fail(400, "Chunk size must be above zero");
        if (mode === "judge" || cluster !== "mainnet") {
          const memo = `Steward|judge|${symbol}|c${index}|${tokens.toFixed(4)}|paper`;
          return json({
            attribution: ATTRIBUTION,
            sign: { kind: "devnet-memo", cluster: "devnet", memo, note: "Paper chunk. Jupiter has no devnet. The memo is not a swap." },
          });
        }
        const decimals = Number(body.decimals);
        if (!(decimals >= 0)) return fail(400, "Decimals are required for a mainnet swap");
        const swap = await jupiterSwap({
          quoteUrl: deps.env.jupiterQuoteUrl,
          swapUrl: deps.env.jupiterSwapUrl,
          apiKey: deps.env.jupiterApiKey,
          mint,
          decimals,
          tokens,
          user: wallet,
          fetch: deps.fetch,
        });
        if (!swap) return fail(502, "Jupiter did not build this chunk. Live swaps are mainnet-only.");
        return json({ attribution: ATTRIBUTION, sign: { kind: "jupiter-swap", cluster: "mainnet", transaction: swap.transaction, outUsd: swap.outUsd } });
      }
      if (req.method === "POST" && url.pathname === "/v1/devices") {
        const body = await readBody(req);
        const wallet = requireWallet(body.wallet);
        const pushToken = String(body.pushToken ?? "");
        if (!pushToken.startsWith("ExponentPushToken")) return fail(400, "Expected an Expo push token");
        deps.store.update((db) => {
          db.devices = db.devices.filter((d) => d.wallet !== wallet);
          db.devices.push({ wallet, pushToken, updatedAt: new Date(now()).toISOString() });
        });
        return json({ ok: true });
      }
      return fail(404, "Not found");
    } catch (err) {
      const status = err instanceof CoinGeckoError ? err.status : err && typeof err === "object" && "status" in err ? Number((err as { status: number }).status) : err instanceof Error && err.name === "BudgetError" ? 429 : 500;
      const message = err instanceof Error ? err.message : "Proxy error";
      return fail(Number.isFinite(status) && status >= 400 ? status : 500, message);
    }
  }

  /** Prices, the trailing high's candles and the creator's sales for one armed run. Anything that fails is left null, which never fires it. */
  async function observeTrigger(run: RunRecord, at: number) {
    const t = run.mandate.trigger!;
    const w = run.watch!;
    const mint = run.mandate.tokenMint;
    let marketPriceUsd: number | null = null;
    let probePriceUsd: number | null = null;
    let closes: number[] = [];
    let devSale: DevSale | null = null;
    if (!cg.configured) {
      // Sample book: one sample price stands for both sources. Labelled sample data on the phone.
      const parts = fixtureCatalog().find((p) => p.mint === mint);
      const price = parts ? assembleRow(parts).priceUsd : null;
      return { marketPriceUsd: price, probePriceUsd: price, closes, devSale: null };
    }
    if (watchesPrice(t)) {
      const poolsBody = await softGet(`/onchain/networks/solana/tokens/${mint}/pools`, { page: 1 }, 60_000);
      const pool = poolsBody ? (mapPools(poolsBody, mint)[0] ?? null) : null;
      marketPriceUsd = pool && pool.priceUsd > 0 ? pool.priceUsd : null;
      if (marketPriceUsd && run.decimals > 0) {
        const tokens = PROBE_USD / marketPriceUsd;
        const quotes = await jupiterQuotes({ quoteUrl: deps.env.jupiterQuoteUrl, apiKey: deps.env.jupiterApiKey, mint, decimals: run.decimals, sizes: [tokens], fetch: deps.fetch }).catch(() => null);
        const q = quotes?.[0];
        probePriceUsd = q && q.inTokens > 0 && q.outUsd > 0 ? q.outUsd / q.inTokens : null;
      }
      if (t.trailingPct && pool?.address && BASE58.test(pool.address)) {
        const hours = Math.min(1000, Math.max(2, Math.ceil((at - Date.parse(w.armedAt)) / 3_600_000) + 1));
        const ohlcv = await softGet(`/onchain/networks/solana/pools/${pool.address}/ohlcv/hour`, { aggregate: 1, limit: hours, currency: "usd", token: mint }, 15 * 60_000);
        if (ohlcv) closes = closesSince(mapOhlcv(ohlcv), w.armedAt);
      }
    }
    if (t.onDevSell) {
      const info = await softGet(`/onchain/networks/solana/tokens/${mint}/info`, {}, 60 * 60_000);
      const dev = info ? developerOf(info) : null;
      if (dev) {
        const trades = await softGet(
          `/onchain/networks/solana/wallets/${dev}/trades`,
          { from: w.armedAt.slice(0, 16), to: new Date(at).toISOString().slice(0, 16), per_page: 300 },
          10 * 60_000,
        );
        if (trades) devSale = creatorSales(mapWalletTrades(trades), mint, dev, w.armedAt);
      }
    }
    return { marketPriceUsd, probePriceUsd, closes, devSale };
  }

  /** One check of an armed run. When the trigger fires, plans the exit from now and raises a due alert with the run id. */
  async function watchTrigger(run: RunRecord, at: number): Promise<void> {
    const t = run.mandate.trigger!;
    const w = run.watch!;
    const symbol = run.row.symbol;
    const patch = (fn: (r: RunRecord) => void) =>
      deps.store.update((db) => {
        const r = db.runs.find((x) => x.id === run.id);
        if (r) fn(r);
      });
    if (at > Date.parse(w.endsAt)) {
      const reason = "The watch ended without the trigger firing. Nothing was sold.";
      patch((r) => Object.assign(r.watch!, { endedAt: new Date(at).toISOString(), endReason: reason }));
      remember(run, "blocked", `${symbol} watch ended`, reason);
      await send(run.wallet, `${symbol} watch ended`, reason, { runId: run.id, autosign: false });
      return;
    }
    billed.wallet = run.wallet;
    let seen;
    try {
      seen = await observeTrigger(run, at);
    } catch (err) {
      const note = `Could not check the trigger: ${err instanceof Error ? err.message : "check failed"}`;
      patch((r) => Object.assign(r.watch!, { checkedAt: new Date(at).toISOString(), note }));
      return;
    }
    const d = decide(t, w, seen);
    patch((r) =>
      Object.assign(r.watch!, {
        checkedAt: new Date(at).toISOString(),
        note: d.reason,
        peakUsd: d.peakUsd ?? r.watch!.peakUsd,
        marketPriceUsd: seen.marketPriceUsd,
        probePriceUsd: seen.probePriceUsd,
      }),
    );
    if (!d.fire) {
      // The log keeps the first check of the watch. Later checks only update the watch card.
      patch((r) => {
        if (!r.events?.some((e) => e.type === "tick")) appendEvent(r, "tick", { watch: { note: d.reason } }, new Date(at).toISOString());
      });
      return;
    }

    let fresh: RunRecord;
    try {
      const { built } = await resolveBuilt(run.mandate.tokenMint, run.mode, undefined, run.row.balanceTokens);
      fresh = snapshotRun(run.id, run.wallet, run.rule, run.defaultsUsed, run.mandate, built);
    } catch (err) {
      fresh = { ...run, tranches: [] };
      const why = err instanceof Error ? err.message : "planning failed";
      patch((r) => Object.assign(r.watch!, { firedAt: new Date(at).toISOString(), reason: d.reason, kind: d.kind, endedAt: new Date(at).toISOString(), endReason: `Trigger fired but no exit could be planned: ${why}` }));
      remember(run, "blocked", `${symbol} trigger fired, no exit planned`, `It fired because ${d.reason}. ${why}`);
      await send(run.wallet, `${symbol} trigger fired, no exit planned`, why, { runId: run.id, autosign: false });
      return;
    }
    if (!fresh.tranches.length) {
      const why = "The pool cannot take this sale inside the deadline without breaking the limits.";
      patch((r) => Object.assign(r.watch!, { firedAt: new Date(at).toISOString(), reason: d.reason, kind: d.kind, endedAt: new Date(at).toISOString(), endReason: `Trigger fired but no exit could be planned. ${why}` }));
      remember(run, "blocked", `${symbol} trigger fired, no exit planned`, `It fired because ${d.reason}. ${why}`);
      await send(run.wallet, `${symbol} trigger fired, no exit planned`, why, { runId: run.id, autosign: false });
      return;
    }
    const first = fresh.tranches[0]!;
    // A take-profit or dev trigger on a pool fresh off the StonkFun curve waits out the cooldown. A stop or trailing stop does not.
    const firedCheck = launchCheckFor({ ...fresh, watch: { ...run.watch!, firedAt: new Date(at).toISOString(), kind: d.kind } });
    const cool = firedCheck ? launchCooldown({ graduatedAt: firedCheck.graduatedAt, now: new Date(at).toISOString(), stopLossFired: firedCheck.stopLossFired }) : null;
    const dueNow = Date.parse(first.at) <= at && !cool?.block;
    patch((r) => {
      Object.assign(r, {
        row: fresh.row,
        quotes: fresh.quotes,
        hourlyUsd: fresh.hourlyUsd,
        decimals: fresh.decimals,
        liquidity: fresh.liquidity,
        volume: fresh.volume,
        launch: fresh.launch,
        launchCheck: fresh.launchCheck,
        tax: fresh.tax,
        // Tranche 1 is alerted here only when it is due now. A later one gets the usual due alert at its time.
        tranches: fresh.tranches.map((tr, i) =>
          i === 0 && dueNow ? { ...tr, alertedDue: true } : i === 0 && cool?.block ? { ...tr, alertedBlock: COOLDOWN_ALERT_KEY, blockReason: cool.detail } : tr,
        ),
        deadline: fresh.deadline,
        shortfallTokens: fresh.shortfallTokens,
        lastRefreshAt: fresh.lastRefreshAt,
        volumeAssumed: fresh.volumeAssumed,
      });
      Object.assign(r.watch!, { firedAt: new Date(at).toISOString(), reason: d.reason, kind: d.kind });
      appendEvent(r, "plan_created", planPayload(r, { at: new Date(at).toISOString(), reason: d.reason, ...(d.kind ? { kind: d.kind } : {}) }), new Date(at).toISOString());
    });
    const title = `${symbol} exit triggered`;
    const next = dueNow
      ? `${run.mode === "judge" ? "Paper tranche 1 can be signed on devnet." : "Tranche 1 passed planning."} Tap Sign exit.`
      : cool?.block
        ? `Tranche 1 waits for the StonkFun launch cooldown: ${cool.detail}. You get a notification when it is due.`
        : `Tranche 1 is planned for ${first.at.slice(11, 16)} UTC. You get a notification when it is due.`;
    const body = `Armed ${describeTrigger(t)}. It fired: ${d.reason}. ${next}`;
    remember(run, dueNow ? "due" : "fired", title, body);
    await send(run.wallet, title, body, { runId: run.id, autosign: dueNow });
  }

  /** Keeps what a checked sale would bring, so the fill is recorded at the price it was signed at. */
  function keepOut(id: string, index: number, usd: number) {
    if (!(usd > 0)) return;
    deps.store.update((db) => {
      const t = db.runs.find((r) => r.id === id)?.tranches.find((x) => x.index === index);
      if (t && t.status !== "signed") t.checkedOutUsd = usd;
    });
  }

  /** Remembers the sale that passed its checks and went to the wallet. */
  function keepCleared(id: string, index: number, cleared: NonNullable<TrancheState["cleared"]>) {
    deps.store.update((db) => {
      const t = db.runs.find((r) => r.id === id)?.tranches.find((x) => x.index === index);
      if (t && t.status !== "signed") t.cleared = cleared;
    });
  }

  /** Adds one event to a stored run's log. */
  function logEvent(id: string, type: EventType, payload: Record<string, unknown>, at = new Date(now()).toISOString()) {
    deps.store.update((db) => {
      const r = db.runs.find((x) => x.id === id);
      if (r) appendEvent(r, type, payload, at);
    });
  }

  /** The fill's score against the pool's other trades. Sample data and a missing pool have none, and say so. */
  async function scoreRun(run: RunRecord, fill: { tokensSold: number; usdReceived: number }, atMs: number): Promise<Score> {
    if (!cg.configured) return { benchmark: null, note: "Sample data has no pool trades to compare with, so this fill has no score" };
    const pool = run.row.poolAddress ?? "";
    if (!BASE58.test(pool)) return { benchmark: null, note: "No pool address for this token, so this fill has no score" };
    const mint = run.mandate.tokenMint;
    billed.wallet = run.wallet;
    return scoreFill(fill, atMs, run.tax?.bps ?? 0, async (fromMs, toMs) => {
      const body = await cg.get(`/onchain/networks/solana/pools/${pool}/trades/range`, { from: new Date(fromMs).toISOString().slice(0, 16), to: new Date(toMs).toISOString().slice(0, 16), token: mint, per_page: 300 }, 60_000);
      return mapPoolTrades(body, mint);
    });
  }

  function remember(run: RunRecord, kind: "due" | "blocked" | "fired", title: string, body: string) {
    deps.store.update((db) => {
      db.alerts.unshift({ id: crypto.randomUUID(), wallet: run.wallet, runId: run.id, kind, title, body, createdAt: new Date(now()).toISOString() });
    });
  }

  async function tick(): Promise<void> {
    const at = now();
    for (const run of deps.store.read().runs) {
      if (run.killed || !run.mandate.trigger || !isWatching(run.watch) || !checkDue(run.watch, at)) continue;
      await watchTrigger(run, at).catch((err) => console.error(`Trigger check for ${run.id} failed: ${err instanceof Error ? err.message : err}`));
    }
    for (const stored of deps.store.read().runs) {
      const waiting = stored.tranches.filter((t) => t.status === "pending" && Date.parse(t.at) <= at);
      if (!waiting.length) continue;
      let run = atMarket(stored);
      const over = stored.killed || at > Date.parse(stored.deadline);
      if (!over && at >= (marketRetry.get(stored.id) ?? 0)) {
        run = await refreshMarket(stored, Math.min(...waiting.map(dueMaxAgeMs))).catch((err) => {
          // These checks only decide what to announce. Signing runs them again.
          marketRetry.set(stored.id, at + 5 * 60_000);
          console.error(`Market read for ${stored.id} failed: ${err instanceof Error ? err.message : err}`);
          return run;
        });
      }
      for (const tranche of run.tranches) {
        if (tranche.status !== "pending") continue;
        if (Date.parse(tranche.at) > at) continue;
        const fresh = impactNow(run, tranche.sizeTokens);
        const outcome = runChecks(guardContext(run, tranche, new Date(at).toISOString(), fresh), run.mode === "judge" || run.row.impactSource !== "jupiter", launchCheckFor(run));
        if (!outcome.pass) {
          const cooling = outcome.guard === "launchCooldown";
          const key = holdKey(outcome);
          if (tranche.alertedBlock === key) {
            // The same hold, with the latest figures.
            if (tranche.blockReason !== outcome.reason) setHold(run.id, tranche.index, outcome.reason);
            continue;
          }
          const title = cooling
            ? `${run.row.symbol} tranche waits for the launch cooldown`
            : outcome.guard === "participationCap"
              ? `${run.row.symbol} tranche waits for a busier hour`
              : `${run.row.symbol} tranche blocked`;
          const body = outcome.reason;
          logEvent(run.id, "guard_blocked", blockedPayload(tranche.index, outcome), new Date(at).toISOString());
          rememberAlert(run, tranche.index, "blocked", title, body, outcome.reason, key);
          await send(run.wallet, title, body, { runId: run.id, autosign: false });
          continue;
        }
        // It passes now, so an old hold is over. A new one is announced again.
        if (tranche.blockReason || tranche.alertedBlock) setHold(run.id, tranche.index, undefined);
        if (!tranche.alertedDue) {
          const title = `${run.row.symbol} tranche is due`;
          const body = run.mode === "judge" ? `Paper tranche ${tranche.index + 1} can be signed on devnet. Tap Sign exit.` : `Tranche ${tranche.index + 1} passed the guards. Tap Sign exit.`;
          rememberAlert(run, tranche.index, "due", title, body, undefined);
          await send(run.wallet, title, body, { runId: run.id, autosign: true });
        }
      }
    }
  }

  /** Updates why a waiting tranche is held, or clears it when the checks pass. No alert. */
  function setHold(runId: string, index: number, reason: string | undefined) {
    deps.store.update((db) => {
      const t = db.runs.find((r) => r.id === runId)?.tranches.find((x) => x.index === index);
      if (!t || t.status !== "pending") return;
      if (reason !== undefined) {
        t.blockReason = reason;
        return;
      }
      delete t.blockReason;
      delete t.alertedBlock;
    });
  }

  function rememberAlert(run: RunRecord, index: number, kind: "due" | "blocked", title: string, body: string, block: string | undefined, key = block) {
    deps.store.update((db) => {
      const t = db.runs.find((r) => r.id === run.id)?.tranches.find((x) => x.index === index);
      if (!t) return;
      if (kind === "due") {
        t.alertedDue = true;
      }
      if (kind === "blocked" && block) {
        t.alertedBlock = key;
        t.blockReason = block;
        if (endsSale(block)) t.status = "blocked";
      }
      db.alerts.unshift({ id: crypto.randomUUID(), wallet: run.wallet, runId: run.id, kind, title, body, createdAt: new Date(now()).toISOString() });
    });
  }

  async function send(wallet: string, title: string, body: string, data?: { runId: string; autosign: boolean }) {
    const device = deps.store.read().devices.find((d) => d.wallet === wallet);
    if (!device || !deps.push) return;
    await deps.push(device.pushToken, title, body, data).catch(() => undefined);
  }

  return { handle, tick, store: deps.store };
}

async function readWalletTokens(fetchImpl: AppDeps["fetch"], rpcUrl: string, wallet: string): Promise<ChainHolding[]> {
  async function call(method: string, params: unknown[]): Promise<any> {
    const res = await fetchImpl(rpcUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    if (res.status >= 400) throw new Error(`RPC ${res.status}`);
    const body = res.body as { error?: { message?: string }; result?: any };
    if (body?.error) throw new Error(body.error.message ?? "RPC error");
    return body?.result ?? body;
  }
  const [spl, token2022, balance] = await Promise.all([
    call("getTokenAccountsByOwner", [wallet, { programId: TOKEN_PROGRAM }, { encoding: "jsonParsed" }]),
    call("getTokenAccountsByOwner", [wallet, { programId: TOKEN_2022 }, { encoding: "jsonParsed" }]),
    call("getBalance", [wallet]),
  ]);
  const holdings = [...parseTokenAccounts(spl, "spl"), ...parseTokenAccounts(token2022, "token-2022")];
  const sol = nativeSol(balance?.value ?? 0);
  if (sol && sol.balance > 0.0001) holdings.unshift(sol);
  return holdings;
}

/** A held sale as core's guard_blocked event carries it. The launch cooldown is a wait, so it does not count as a retry. */
function blockedPayload(index: number, outcome: Extract<GuardOutcome, { pass: false }>): Record<string, unknown> {
  return {
    trancheIndex: index,
    result: { pass: false, guard: outcome.guard, reason: outcome.reason, action: outcome.action },
    trail: outcome.trail,
    skipped: false,
    countsAsRetry: outcome.guard !== "launchCooldown",
  };
}

function requireWallet(wallet: string): string {
  if (!BASE58.test(wallet)) throw Object.assign(new Error("Connect a wallet first"), { status: 400 });
  return wallet;
}

function soft(err: unknown): boolean {
  return err instanceof CoinGeckoError && (err.status === 400 || err.status === 404);
}

function publicRun(run: RunRecord) {
  return {
    id: run.id,
    wallet: run.wallet,
    mode: run.mode,
    rule: run.rule,
    defaultsUsed: run.defaultsUsed,
    mandate: run.mandate,
    row: run.row,
    tranches: run.tranches,
    deadline: run.deadline,
    createdAt: run.createdAt,
    volumeAssumed: run.volumeAssumed,
    label: run.mode === "judge" ? "JUDGE MODE · DEVNET · PAPER FILL" : "MAINNET · JUPITER SWAP",
    killed: run.killed,
    /** Armed state of a run with a trigger: arming price, high so far, last check and why it fired. Null otherwise. */
    watch: run.watch ?? null,
    /** Launch stage when planned. A StonkFun coin carries its graduation time for the launch cooldown. */
    launch: run.launch ?? null,
  };
}

export type PocketApp = ReturnType<typeof createApp>;
