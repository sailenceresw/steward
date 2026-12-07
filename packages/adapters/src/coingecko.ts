import {
  derive,
  makeSource,
  medianHourlyVolume,
  sourced,
  traderStats,
  type Candle,
  type Holder,
  type LiquidityEvent,
  type LiquidityHour,
  type PoolSnapshot,
  type PoolTrade,
  type Source,
  type Sourced,
  type TraderTrade,
  type VolumeHour,
  type WalletTrade,
} from "@steward/core";
import { TtlCache } from "./cache";
import { fetchJson, HttpError, RateLimiter } from "./http";

const NET = "solana";

/** Cache time per endpoint family, in ms. */
export const TTL = {
  prices: 60_000,
  pools: 60_000,
  wallet: 60_000,
  pnl: 5 * 60_000,
  holders: 10 * 60_000,
  walletTrades: 10 * 60_000,
  ohlcv: 15 * 60_000,
  tradesRecent: 30_000,
  tradesHistorical: 24 * 3_600_000,
  traders: 60_000,
  liquidity: 15 * 60_000,
  info: 60 * 60_000,
  megafilter: 10 * 60_000,
  coinsList: 24 * 3_600_000,
  insights: 30 * 60_000,
} as const;

export type WalletBalance = {
  mint: string;
  symbol: string;
  name: string;
  decimals: number;
  coingeckoCoinId: string | null;
  tokenType: string;
  balance: Sourced<number>;
  priceUsd: Sourced<number> | null;
  valueUsd: Sourced<number> | null;
  totalReserveUsd: number | null;
};

export type PoolInfo = {
  address: string;
  name: string;
  dex: string;
  baseIsToken: boolean;
  tokenPriceUsd: Sourced<number>;
  reserveUsd: Sourced<number>;
  volumeH24Usd: Sourced<number>;
  volumeH1Usd: Sourced<number>;
  priceChangeH1Pct: Sourced<number> | null;
};

export type TokenInfo = {
  symbol: string;
  name: string;
  decimals: number;
  coingeckoCoinId: string | null;
  mintAuthority: Sourced<string | null>;
  freezeAuthority: Sourced<string | null>;
  honeypot: Sourced<string | null>;
  verified: Sourced<boolean | null>;
  gtScore: Sourced<number | null>;
  holderCount: Sourced<number | null>;
  top10Pct: Sourced<number | null>;
  /** The wallet Coingecko names as the token's creator, or null. */
  developerAddress: Sourced<string | null>;
  /** That wallet's share of supply, in percent. */
  developerHoldingPct: Sourced<number | null>;
};

const num =(x: unknown): number => (x === null || x === undefined || x === "" ? NaN : Number(x));

/** The pool that actually trades: highest 24h volume, then liquidity. Timing data comes from here. */
export function pickMainPool(pools: PoolInfo[]): PoolInfo | undefined {
  return [...pools].sort((x, y) => y.volumeH24Usd.value - x.volumeH24Usd.value || y.reserveUsd.value - x.reserveUsd.value)[0];
}

export function isoMinute(ms: number): string {
  return new Date(ms).toISOString().slice(0, 16);
}

/**
 * The single gateway to Coingecko. Every response is cached with a per-endpoint TTL,
 * calls stay under the plan's rate limit, and every value comes back sourced.
 */
export class CoingeckoGateway {
  readonly cache = new TtlCache();
  readonly limiter: RateLimiter;
  calls = 0;

  constructor(
    private readonly apiKey: string,
    private readonly baseUrl = "https://pro-api.coingecko.com/api/v3",
    perMinute = 450,
  ) {
    this.limiter = new RateLimiter(perMinute, 60_000);
  }

  /** Raw GET through the cache. Returns the JSON and the provenance of this fetch. */
  async get<T>(endpoint: string, params: Record<string, string | number | undefined>, ttlMs: number): Promise<{ json: T; source: Source }> {
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") clean[k] = String(v);
    const qs = new URLSearchParams(clean).toString();
    const url = `${this.baseUrl}${endpoint}${qs ? `?${qs}` : ""}`;
    const { value, cachedAt } = await this.cache.getOrLoad(url, ttlMs, async () => {
      this.calls++;
      return fetchJson<T>(url, {
        headers: { "x-cg-pro-api-key": this.apiKey, accept: "application/json" },
        limiter: this.limiter,
      });
    });
    return { json: value as T, source: makeSource("coingecko", endpoint, clean, new Date(cachedAt).toISOString()) };
  }

  /** USD price of a Solana token from Coingecko's onchain simple price. Null when Coingecko has none. */
  async onchainPriceUsd(mint: string, label = "Token price"): Promise<Sourced<number> | null> {
    const endpoint = `/onchain/simple/networks/${NET}/token_price/${mint}`;
    const { json, source } = await this.get<any>(endpoint, {}, 60_000);
    const v = num(json?.data?.attributes?.token_prices?.[mint]);
    return Number.isFinite(v) && v > 0 ? sourced(v, source, `token_prices.${mint}`, { unit: "price", label }) : null;
  }

  async ping(): Promise<boolean> {
    const { json } = await this.get<{ gecko_says?: string }>("/ping", {}, 1);
    return !!json.gecko_says;
  }

  async walletBalances(address: string): Promise<WalletBalance[]> {
    const endpoint = `/onchain/wallets/${address}/balances`;
    const { json, source } = await this.get<any>(endpoint, { networks: NET, per_page: 100, sort: "value_usd_desc" }, TTL.wallet);
    const list: any[] = json?.data?.attributes?.balances ?? [];
    return list.map((b, i) => {
      const bal = b.balance !== null && b.balance !== undefined ? num(b.balance) : num(b.balance_raw) / 10 ** num(b.decimals);
      const path = `balances[${i}]`;
      return {
        mint: b.address,
        symbol: b.symbol ?? "?",
        name: b.name ?? b.symbol ?? b.address,
        decimals: num(b.decimals),
        coingeckoCoinId: b.coingecko_coin_id ?? null,
        tokenType: b.token_type,
        balance: sourced(bal, source, `${path}.balance`, { unit: "tokens", label: `${b.symbol} balance` }),
        priceUsd: Number.isFinite(num(b.price_usd))
          ? sourced(num(b.price_usd), source, `${path}.price_usd`, { unit: "price", label: `${b.symbol} price` })
          : null,
        valueUsd: Number.isFinite(num(b.value_usd))
          ? sourced(num(b.value_usd), source, `${path}.value_usd`, { unit: "usd", label: "Marked value" })
          : null,
        totalReserveUsd: Number.isFinite(num(b.total_reserve_in_usd)) ? num(b.total_reserve_in_usd) : null,
      };
    });
  }

  async walletPnl(address: string): Promise<Map<string, { realized: Sourced<number | null>; unrealized: Sourced<number | null> }>> {
    const endpoint = `/onchain/wallets/${address}/pnl`;
    const { json, source } = await this.get<any>(endpoint, { networks: NET, per_page: 300 }, TTL.pnl);
    const out = new Map<string, { realized: Sourced<number | null>; unrealized: Sourced<number | null> }>();
    (json?.data?.attributes?.token_stats ?? []).forEach((t: any, i: number) => {
      const r = num(t.realized_pnl_usd);
      const u = num(t.unrealized_pnl_usd);
      out.set(t.address, {
        realized: sourced(Number.isFinite(r) ? r : null, source, `token_stats[${i}].realized_pnl_usd`, { unit: "usd", label: "Realised PnL" }),
        unrealized: sourced(Number.isFinite(u) ? u : null, source, `token_stats[${i}].unrealized_pnl_usd`, {
          unit: "usd",
          label: "Unrealised PnL",
        }),
      });
    });
    return out;
  }

  /**
   * A wallet's DEX trades on Solana in a window of at most 30 days, newest first, without the ones
   * Coingecko flags as anomalous. Reads up to `maxPages` pages of 300.
   */
  async walletTrades(wallet: string, fromMs: number, toMs: number, maxPages = 2): Promise<Sourced<WalletTrade[]> & { more: boolean }> {
    const endpoint = `/onchain/networks/${NET}/wallets/${wallet}/trades`;
    const out: WalletTrade[] = [];
    let cursor: string | undefined;
    let source: Source | null = null;
    for (let page = 0; page < maxPages; page++) {
      const r = await this.get<any>(endpoint, { from: isoMinute(fromMs), to: isoMinute(toMs), per_page: 300, cursor }, TTL.walletTrades);
      source ??= r.source;
      for (const t of r.json?.data ?? []) {
        const a = t.attributes;
        if (a.is_anomalous) continue;
        out.push({
          ts: Math.floor(Date.parse(a.block_timestamp) / 1000),
          txHash: a.tx_hash,
          pool: a.pool_address,
          dex: a.pool_dex ?? "",
          fromMint: a.from_token_address,
          toMint: a.to_token_address,
          fromAmount: num(a.from_token_amount),
          toAmount: num(a.to_token_amount),
          priceFromUsd: num(a.price_from_in_usd),
          priceToUsd: num(a.price_to_in_usd),
          volumeUsd: num(a.volume_in_usd),
        });
      }
      cursor = r.json?.meta?.next_cursor ?? undefined;
      if (!cursor) break;
    }
    out.sort((a, b) => b.ts - a.ts);
    // `more` is true when pages were left unread, so the trades do not reach back to `fromMs`.
    return { ...sourced(out, source!, "data", { label: "Wallet DEX trades" }), more: !!cursor };
  }

  /** Net token change for a wallet from its DEX trades in a window: buys minus sells. */
  async walletNetChange(wallet: string, mint: string, fromMs: number, toMs: number): Promise<{ net: number; trades: number; source: Source }> {
    const endpoint = `/onchain/networks/${NET}/wallets/${wallet}/trades`;
    let net = 0;
    let trades = 0;
    let cursor: string | undefined;
    let source: Source | null = null;
    for (let page = 0; page < 3; page++) {
      const r = await this.get<any>(
        endpoint,
        { token: mint, from: isoMinute(fromMs), to: isoMinute(toMs), per_page: 300, cursor },
        TTL.walletTrades,
      );
      source ??= r.source;
      for (const t of r.json?.data ?? []) {
        const a = t.attributes;
        trades++;
        if (a.to_token_address === mint) net += num(a.to_token_amount) || 0;
        if (a.from_token_address === mint) net -= num(a.from_token_amount) || 0;
      }
      cursor = r.json?.meta?.next_cursor ?? undefined;
      if (!cursor) break;
    }
    return { net, trades, source: source! };
  }

  /**
   * Net token change for a wallet in a window from all its token transfers (in minus out).
   * This sees transfers to exchanges as well as swaps. Falls back to DEX trades if transfers fail.
   */
  async walletNetFlow(wallet: string, mint: string, fromMs: number, toMs: number): Promise<{ net: number; count: number; method: "transfers" | "trades"; source: Source }> {
    const endpoint = `/onchain/networks/${NET}/wallets/${wallet}/transfers`;
    try {
      let net = 0;
      let count = 0;
      let cursor: string | undefined;
      let source: Source | null = null;
      for (let page = 0; page < 3; page++) {
        const r = await this.get<any>(endpoint, { token: mint, from: isoMinute(fromMs), to: isoMinute(toMs), per_page: 300, cursor }, TTL.walletTrades);
        source ??= r.source;
        for (const t of r.json?.data ?? []) {
          const a = t.attributes;
          const amt = a.amount !== null && a.amount !== undefined ? num(a.amount) : num(a.amount_raw) / 10 ** num(a.decimals);
          if (!Number.isFinite(amt)) continue;
          net += a.direction === "in" ? amt : -amt;
          count++;
        }
        cursor = r.json?.meta?.next_cursor ?? undefined;
        if (!cursor) break;
      }
      return { net, count, method: "transfers", source: source! };
    } catch {
      const r = await this.walletNetChange(wallet, mint, fromMs, toMs);
      return { net: r.net, count: r.trades, method: "trades", source: r.source };
    }
  }

  async topHolders(mint: string, holders = 20): Promise<Sourced<Holder[]>> {
    const endpoint = `/onchain/networks/${NET}/tokens/${mint}/top_holders`;
    const { json, source } = await this.get<any>(endpoint, { holders }, TTL.holders);
    const list: Holder[] = (json?.data?.attributes?.holders ?? []).map((h: any) => ({
      address: h.address,
      label: h.label ?? null,
      amount: num(h.amount),
      percentage: num(h.percentage),
    }));
    return sourced(list, source, "holders", { label: "Top holders" });
  }

  async holdersChart(mint: string, days: "7" | "30" | "max" = "7"): Promise<Sourced<Array<[string, number]>>> {
    const endpoint = `/onchain/networks/${NET}/tokens/${mint}/holders_chart`;
    const { json, source } = await this.get<any>(endpoint, { days }, TTL.holders);
    return sourced(json?.data?.attributes?.token_holders_list ?? [], source, "token_holders_list", { label: "Holder count history" });
  }

  async tokenInfo(mint: string): Promise<TokenInfo> {
    const endpoint = `/onchain/networks/${NET}/tokens/${mint}/info`;
    const { json, source } = await this.get<any>(endpoint, {}, TTL.info);
    const a = json?.data?.attributes ?? {};
    return {
      symbol: a.symbol ?? "?",
      name: a.name ?? a.symbol ?? mint,
      decimals: num(a.decimals),
      coingeckoCoinId: a.coingecko_coin_id ?? null,
      mintAuthority: sourced(a.mint_authority ?? null, source, "mint_authority", { label: "Mint authority" }),
      freezeAuthority: sourced(a.freeze_authority ?? null, source, "freeze_authority", { label: "Freeze authority" }),
      honeypot: sourced(a.is_honeypot ?? null, source, "is_honeypot", { label: "Honeypot check" }),
      verified: sourced(typeof a.gt_verified === "boolean" ? a.gt_verified : null, source, "gt_verified", { label: "Verified" }),
      gtScore: sourced(Number.isFinite(num(a.gt_score)) ? num(a.gt_score) : null, source, "gt_score", { unit: "ratio", label: "GeckoTerminal score" }),
      holderCount: sourced(Number.isFinite(num(a.holders?.count)) ? num(a.holders.count) : null, source, "holders.count", {
        unit: "count",
        label: "Holder count",
      }),
      top10Pct: sourced(
        Number.isFinite(num(a.holders?.distribution_percentage?.top_10)) ? num(a.holders.distribution_percentage.top_10) : null,
        source,
        "holders.distribution_percentage.top_10",
        { unit: "pct", label: "Top 10 holders' share" },
      ),
      developerAddress: sourced(typeof a.developer_address === "string" && a.developer_address ? a.developer_address : null, source, "developer_address", { label: "Creator wallet" }),
      // A percent: 0.07 means 0.07% of supply (checked against chain balances).
      developerHoldingPct: sourced(Number.isFinite(num(a.developer_holding_percentage)) ? num(a.developer_holding_percentage) : null, source, "developer_holding_percentage", {
        unit: "pct",
        label: "Creator wallet's share of supply",
      }),
    };
  }

  /** The token's pools, most liquid first. Prices are for this token whichever side of the pool it sits on. */
  async tokenPools(mint: string): Promise<PoolInfo[]> {
    const endpoint = `/onchain/networks/${NET}/tokens/${mint}/pools`;
    const { json, source } = await this.get<any>(endpoint, { page: 1 }, TTL.pools);
    const pools: PoolInfo[] = (json?.data ?? []).map((p: any, i: number) => {
      const a = p.attributes;
      const baseId: string = p.relationships?.base_token?.data?.id ?? "";
      const baseIsToken = baseId.endsWith(`_${mint}`);
      const price = baseIsToken ? num(a.base_token_price_usd) : num(a.quote_token_price_usd);
      const path = `data[${i}].attributes`;
      return {
        address: a.address,
        name: a.name,
        dex: p.relationships?.dex?.data?.id ?? "",
        baseIsToken,
        tokenPriceUsd: sourced(price, source, `${path}.${baseIsToken ? "base" : "quote"}_token_price_usd`, { unit: "price", label: "Pool price" }),
        reserveUsd: sourced(num(a.reserve_in_usd) || 0, source, `${path}.reserve_in_usd`, { unit: "usd", label: "Pool liquidity" }),
        volumeH24Usd: sourced(num(a.volume_usd?.h24) || 0, source, `${path}.volume_usd.h24`, { unit: "usd", label: "Pool volume 24h" }),
        volumeH1Usd: sourced(num(a.volume_usd?.h1) || 0, source, `${path}.volume_usd.h1`, { unit: "usd", label: "Pool volume 1h" }),
        priceChangeH1Pct: Number.isFinite(num(a.price_change_percentage?.h1))
          ? sourced(num(a.price_change_percentage.h1), source, `${path}.price_change_percentage.h1`, { unit: "pct", label: "Price change, last hour" })
          : null,
      };
    });
    return pools.sort((x, y) => y.reserveUsd.value - x.reserveUsd.value);
  }

  /** Hourly candles in USD for this token in one pool, oldest first, empty hours included. */
  async poolOhlcvHourly(pool: string, mint: string, limit = 168, beforeTs?: number): Promise<Sourced<Candle[]>> {
    const endpoint = `/onchain/networks/${NET}/pools/${pool}/ohlcv/hour`;
    const { json, source } = await this.get<any>(
      endpoint,
      { aggregate: 1, limit, currency: "usd", token: mint, include_empty_intervals: "true", before_timestamp: beforeTs },
      beforeTs ? TTL.tradesHistorical : TTL.ohlcv,
    );
    const list: Candle[] = (json?.data?.attributes?.ohlcv_list ?? [])
      .map((c: any[]) => c.map(Number) as Candle)
      .sort((a: Candle, b: Candle) => a[0] - b[0]);
    return sourced(list, source, "ohlcv_list", { label: "Hourly pool candles" });
  }

  /** Trades in a pool between two times, priced for this token. */
  async poolTradesRange(pool: string, mint: string, fromMs: number, toMs: number): Promise<Sourced<PoolTrade[]>> {
    const endpoint = `/onchain/networks/${NET}/pools/${pool}/trades/range`;
    const historical = Date.now() - toMs > 3_600_000;
    const { json, source } = await this.get<any>(
      endpoint,
      { from: isoMinute(fromMs), to: isoMinute(toMs), token: mint, per_page: 300 },
      historical ? TTL.tradesHistorical : TTL.tradesRecent,
    );
    const trades: PoolTrade[] = (json?.data ?? [])
      .map((t: any) => {
        const a = t.attributes;
        const fromIsToken = a.from_token_address === mint;
        return {
          ts: Math.floor(Date.parse(a.block_timestamp) / 1000),
          kind: a.kind,
          tokenPriceUsd: num(fromIsToken ? a.price_from_in_usd : a.price_to_in_usd),
          tokenAmount: num(fromIsToken ? a.from_token_amount : a.to_token_amount),
          volumeUsd: num(a.volume_in_usd),
          trader: a.tx_from_address,
        } as PoolTrade;
      })
      .filter((t: PoolTrade) => t.ts * 1000 >= fromMs && t.ts * 1000 <= toMs);
    return sourced(trades, source, "data", { label: "Pool trades" });
  }

  /** Add and remove events for a pool, newest first. Null when the DEX is not tracked. */
  async liquidityEvents(pool: string, maxPages = 4, opts: { ttlMs?: number; sinceTs?: number } = {}): Promise<Sourced<LiquidityEvent[]> | null> {
    const endpoint = `/onchain/networks/${NET}/pools/${pool}/liquidity_events`;
    const out: LiquidityEvent[] = [];
    let cursor: string | undefined;
    let source: Source | null = null;
    try {
      for (let page = 0; page < maxPages; page++) {
        const r = await this.get<any>(endpoint, { per_page: 50, cursor }, opts.ttlMs ?? TTL.liquidity);
        source ??= r.source;
        for (const e of r.json?.data ?? []) {
          const a = e.attributes;
          out.push({ ts: Math.floor(Date.parse(a.block_timestamp) / 1000), kind: a.kind, volumeUsd: num(a.volume_in_usd) || 0 });
        }
        cursor = r.json?.meta?.next_cursor ?? undefined;
        if (!cursor) break;
        // Events come newest first: stop once a page reaches back past the window asked for.
        if (opts.sinceTs !== undefined && out.length && Math.min(...out.map((e) => e.ts)) < opts.sinceTs) break;
      }
    } catch (err) {
      if (err instanceof HttpError && (err.status === 400 || err.status === 404)) return null;
      throw err;
    }
    return source ? sourced(out, source, "data", { label: "Liquidity events" }) : null;
  }

  /**
   * The last hour of liquidity for the LP pull alarm (see docs/DATA_SOURCES.md). Liquidity events
   * where Coingecko tracks the pool's DEX; otherwise the pool's reserve and price now against the
   * snapshot saved at an earlier tick (an estimate); otherwise unavailable, with the reason.
   */
  async liquidityHour(pool: PoolInfo, nowMs: number, previous: PoolSnapshot | null): Promise<{ hour: LiquidityHour; values: Sourced<unknown>[] }> {
    const reserve = pool.reserveUsd;
    let noEvents = "Coingecko does not track liquidity events for this pool";
    try {
      const since = Math.floor(nowMs / 1000) - 3600;
      // The guard needs the last hour as it is now: a one minute cache, and enough pages to reach an hour back.
      const ev = await this.liquidityEvents(pool.address, 6, { ttlMs: 60_000, sinceTs: since });
      if (ev) {
        const hour = ev.value.filter((e) => e.ts >= since);
        const sum = (k: LiquidityEvent["kind"]) => hour.filter((e) => e.kind === k).reduce((a, e) => a + e.volumeUsd, 0);
        return {
          hour: { kind: "events", addedUsd: sum("add"), removedUsd: sum("remove"), removeEvents: hour.filter((e) => e.kind === "remove").length, depthNowUsd: reserve.value },
          values: [{ ...ev, value: `${hour.length} liquidity events in the last hour` }, reserve],
        };
      }
    } catch (err) {
      // A failed call falls through to the snapshot comparison, like an untracked pool.
      noEvents = `the liquidity events call failed (${(err as Error).message.slice(0, 80)})`;
    }
    if (!previous) return { hour: { kind: "unavailable", reason: `${noEvents}, and no earlier pool snapshot has been saved for this run yet` }, values: [] };
    // Reserves of two different pools say nothing about a pull.
    if (previous.pool && previous.pool !== pool.address) return { hour: { kind: "unavailable", reason: `${noEvents}, and the saved snapshot is from a different pool` }, values: [] };
    return {
      hour: {
        kind: "snapshots",
        reserveBeforeUsd: previous.reserveUsd,
        priceBeforeUsd: previous.priceUsd,
        reserveNowUsd: reserve.value,
        priceNowUsd: pool.tokenPriceUsd.value,
        minutesApart: (nowMs - Date.parse(previous.at)) / 60_000,
      },
      values: [reserve, pool.tokenPriceUsd],
    };
  }

  /**
   * Trades in a pool over the last 24 hours, following next_cursor for up to
   * `maxPages` pages of 300. `complete` is false when pages were left, so the trades do not reach
   * back the whole day. The end time is rounded down to the minute so ticks in one minute share a fetch.
   */
  async dayTrades(pool: string, nowMs: number, maxPages = 10): Promise<{ trades: TraderTrade[]; complete: boolean; pages: number; source: Source | null }> {
    const endpoint = `/onchain/networks/${NET}/pools/${pool}/trades/range`;
    const to = Math.floor(nowMs / 60_000) * 60;
    const trades: TraderTrade[] = [];
    let cursor: string | undefined;
    let source: Source | null = null;
    let pages = 0;
    do {
      const r = await this.get<any>(endpoint, { from: to - 24 * 3600, to, per_page: 300, cursor }, TTL.traders);
      source ??= r.source;
      pages++;
      for (const t of r.json?.data ?? []) {
        const a = t.attributes;
        if (a?.tx_from_address) trades.push({ ts: Math.floor(Date.parse(a.block_timestamp) / 1000), trader: a.tx_from_address });
      }
      cursor = r.json?.meta?.next_cursor ?? undefined;
    } while (cursor && pages < maxPages);
    return { trades, complete: !cursor, pages, source };
  }

  /**
   * Inputs for the volume concentration check (see docs/DATA_SOURCES.md): the main pool's last-hour
   * volume, the median of its last 24 hourly candles, and unique traders in the last hour against
   * their median per hour, from one paged fetch of the day's trades.
   */
  async volumeHour(pool: PoolInfo, mint: string, nowMs: number): Promise<{ hour: VolumeHour; values: Sourced<unknown>[] }> {
    const at = new Date(nowMs).toISOString();
    const nowSec = Math.floor(nowMs / 1000);
    const values: Sourced<unknown>[] = [pool.volumeH1Usd];
    let medianUsd: number | null = null;
    try {
      const candles = await this.poolOhlcvHourly(pool.address, mint, 26);
      medianUsd = medianHourlyVolume(candles.value, nowSec);
      if (medianUsd !== null) values.push(derive("volumeCheck.medianHourlyVolume", medianUsd, [candles], at, { unit: "usd", label: "Median hourly volume, last 24h", key: pool.address }));
    } catch {
      // No median: the check reports itself unavailable.
    }
    try {
      const day = await this.dayTrades(pool.address, nowMs);
      if (!day.source) return { hour: { volumeH1Usd: pool.volumeH1Usd.value, medianHourlyVolumeUsd: medianUsd, traders: null, tradersMissing: "no trades were returned" }, values };
      const traders = traderStats(day.trades, nowSec, day.complete);
      const tradesValue = sourced(day.trades.length, day.source, "data", { unit: "count", label: `Pool trades read, last 24h (${day.pages} page${day.pages === 1 ? "" : "s"})` });
      values.push(tradesValue, derive("volumeCheck.h1Traders", traders.h1Traders, [tradesValue], at, { unit: "count", label: traders.h1Complete ? "Unique traders, last hour" : `Unique traders, from the last ${traders.h1Trades} trades`, key: pool.address }));
      if (traders.medianHourlyTraders !== null) {
        values.push(derive("volumeCheck.medianHourlyTraders", traders.medianHourlyTraders, [tradesValue], at, { unit: "count", label: `Median unique traders per hour, over ${traders.coveredHours} hours`, key: pool.address }));
      }
      return { hour: { volumeH1Usd: pool.volumeH1Usd.value, medianHourlyVolumeUsd: medianUsd, traders }, values };
    } catch (err) {
      return {
        hour: { volumeH1Usd: pool.volumeH1Usd.value, medianHourlyVolumeUsd: medianUsd, traders: null, tradersMissing: `the trades call failed (${(err as Error).message.slice(0, 80)})` },
        values,
      };
    }
  }

  async megafilter(params: Record<string, string | number>): Promise<any[]> {
    const { json } = await this.get<any[]>("/coins/megafilter", { vs_currency: "usd", asset_platform_id: NET, ...params }, TTL.megafilter);
    return Array.isArray(json) ? json : [];
  }

  /** Coingecko coin id to Solana mint address. */
  async solanaMintsByCoinId(): Promise<Map<string, string>> {
    const { json } = await this.get<any[]>("/coins/list", { include_platform: "true" }, TTL.coinsList);
    const m = new Map<string, string>();
    for (const c of json ?? []) if (c.platforms?.solana) m.set(c.id, c.platforms.solana);
    return m;
  }

  async insights(coinId: string): Promise<Sourced<Array<{ title: string; description: string; posted_at: string }>>> {
    const { json, source } = await this.get<any[]>("/insights", { coin_id: coinId, per_page: 5 }, TTL.insights);
    return sourced(Array.isArray(json) ? json : [], source, "insights", { label: "Coin Insights" });
  }
}
