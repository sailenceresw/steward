import type { Candle, Holder } from "@steward-pocket/desk";
import type { PoolTrades } from "./checks";

export type FetchLike = (url: string, init: RequestInit) => Promise<{ status: number; body: unknown }>;

export class CoinGeckoError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "CoinGeckoError";
  }
}

const num = (x: unknown): number => {
  const n = typeof x === "number" ? x : x === null || x === undefined || x === "" ? NaN : Number(x);
  return Number.isFinite(n) ? n : NaN;
};

export type PoolSnap = {
  address: string;
  name: string;
  dex: string;
  priceUsd: number;
  reserveUsd: number;
  volumeH1Usd: number;
  volumeH24Usd: number;
  change1hPct?: number | null;
  change24hPct?: number | null;
  /** False when the token is the pool's quote side, e.g. a letsbonk coin quoted in BONK. */
  baseIsToken?: boolean;
};

export type TokenMeta = {
  symbol: string;
  name: string;
  decimals: number;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  honeypot: string | null;
};

export type LiquiditySums = { addedUsd: number; removedUsd: number; removeEvents: number } | null;

export type WalletHolding = {
  mint: string;
  symbol: string;
  name: string;
  decimals: number;
  balance: number;
  priceUsd: number | null;
  valueUsd: number | null;
};

export function mapPools(json: any, mint: string): PoolSnap[] {
  const pools: PoolSnap[] = (json?.data ?? []).map((p: any) => {
    const a = p.attributes ?? {};
    const baseId: string = p.relationships?.base_token?.data?.id ?? "";
    const baseIsToken = baseId.endsWith(`_${mint}`);
    const price = baseIsToken ? num(a.base_token_price_usd) : num(a.quote_token_price_usd);
    return {
      address: String(a.address ?? ""),
      name: String(a.name ?? ""),
      dex: String(p.relationships?.dex?.data?.id ?? ""),
      priceUsd: Number.isFinite(price) ? price : 0,
      reserveUsd: num(a.reserve_in_usd) || 0,
      volumeH1Usd: num(a.volume_usd?.h1) || 0,
      volumeH24Usd: num(a.volume_usd?.h24) || 0,
      change1hPct: Number.isFinite(num(a.price_change_percentage?.h1)) ? num(a.price_change_percentage?.h1) : null,
      change24hPct: Number.isFinite(num(a.price_change_percentage?.h24)) ? num(a.price_change_percentage?.h24) : null,
      baseIsToken,
    };
  });
  // The token's main pool is the deepest book that trading backs up. Raw reserve alone
  // is spoofable: SOL's pool list carries "MONERO / SOL" pools reporting $1-2B of
  // reserve with ~$0 traded per hour, which made SOL look like a 0 bps, $2B exit.
  // A real AMM pool turns over at least ~2% of its reserve a day and ~0.2% an hour,
  // so reserve beyond 50x daily or 500x hourly volume is not counted as depth.
  // Raw reserve, then daily volume, break ties (for example when every pool is quiet).
  // Wash trading beats that cap: on 9 Dec the MONERO / SOL pools traded $2-3M a day and
  // still ranked first. What a spoofer cannot fake is the token's side. In every one of
  // those pools SOL is the quote, paired with a coin that prices itself, while SOL's real
  // books (SOL / USDC) list SOL as the base. So pools where the token is the base come
  // first, and a quote-side pool is the main pool only when no base-side pool exists.
  return pools
    .filter((p) => p.address && p.priceUsd > 0)
    .sort(
      (x, y) =>
        Number(y.baseIsToken) - Number(x.baseIsToken) ||
        credibleDepthUsd(y) - credibleDepthUsd(x) ||
        y.reserveUsd - x.reserveUsd ||
        y.volumeH24Usd - x.volumeH24Usd,
    );
}

/** Launchpad bonding curves as CoinGecko on-chain names them (pool `dex` id). */
const LAUNCH_CURVES: Record<string, string> = {
  "pump-fun": "pump.fun",
  stonkfun: "StonkFun",
  "raydium-launchlab": "Raydium LaunchLab",
  "meteora-dbc": "Meteora DBC",
  "letsbonk-fun": "letsbonk.fun",
  "bags-fm": "Bags",
  "boop-fun": "Boop.fun",
  moonshot: "Moonshot",
  moonit: "Moonit",
  heaven: "Heaven",
};
/** Where pump.fun coins trade after they graduate. */
const GRADUATED_FROM: Record<string, string> = { pumpswap: "pump.fun" };

export type LaunchStage = {
  stage: "curve" | "graduated";
  launchpad: string;
  venue: string;
  note: string;
  /** When the coin left the bonding curve, from the StonkFun record. Only StonkFun coins have it. */
  graduatedAt?: string | null;
};

/**
 * Where a long-tail token is in its launch life, read from the pools CoinGecko already returned.
 * A coin still on a bonding curve sells against the curve, not a DEX pool, so its exit math differs.
 */
export function launchStage(pools: PoolSnap[]): LaunchStage | null {
  const main = pools[0];
  if (!main) return null;
  // Only a pool where this token is the base says how it launched. letsbonk coins are
  // quoted in BONK and PumpSwap coins in SOL, so their curve and PumpSwap pools also
  // list BONK and SOL; counting those labelled 2022's Bonk a letsbonk.fun launch.
  const own = (p: PoolSnap) => p.baseIsToken !== false;
  const onCurve = own(main) ? LAUNCH_CURVES[main.dex] : undefined;
  if (onCurve) {
    return {
      stage: "curve",
      launchpad: onCurve,
      venue: main.dex,
      note: `Still on ${onCurve}'s bonding curve. A sale is priced by the curve until the coin graduates to a DEX pool.`,
    };
  }
  const curve = pools.find((p) => own(p) && LAUNCH_CURVES[p.dex]);
  const launchpad = (curve && LAUNCH_CURVES[curve.dex]) || (own(main) ? GRADUATED_FROM[main.dex] : undefined);
  if (!launchpad) return null;
  return {
    stage: "graduated",
    launchpad,
    venue: main.dex,
    note: `Launched on ${launchpad} and graduated. It now trades in a ${main.dex} pool${main.name ? ` (${main.name})` : ""}.`,
  };
}

/**
 * Reserve that trading backs up. One quiet hour should not erase a pool that trades all day:
 * on 9 Dec BOME's $8.4M pool had an hour with no trades and lost to a $252 pool. So the hourly
 * figure is floored at a tenth of the day's average hour. A spoofed pool with a huge reserve and
 * thin daily volume still scores far below a real one.
 */
export function credibleDepthUsd(p: Pick<PoolSnap, "reserveUsd" | "volumeH1Usd" | "volumeH24Usd">): number {
  const hourlyUsd = Math.max(p.volumeH1Usd, p.volumeH24Usd / 240);
  return Math.min(p.reserveUsd, 50 * p.volumeH24Usd, 500 * hourlyUsd);
}

export function mapOhlcv(json: any): Candle[] {
  const list: Candle[] = (json?.data?.attributes?.ohlcv_list ?? [])
    .map((c: unknown[]) => c.map(Number) as Candle)
    .filter((c: Candle) => c.length >= 6 && c.every((n) => Number.isFinite(n)))
    .sort((a: Candle, b: Candle) => a[0] - b[0]);
  return list;
}

export function mapHolders(json: any): Holder[] {
  return (json?.data?.attributes?.holders ?? []).map((h: any) => ({
    address: String(h.address ?? ""),
    label: h.label ?? null,
    amount: num(h.amount) || 0,
    percentage: num(h.percentage) || 0,
  }));
}

export function mapTokenMeta(json: any, mint: string): TokenMeta {
  const a = json?.data?.attributes ?? {};
  const decimals = num(a.decimals);
  return {
    symbol: a.symbol || "?",
    name: a.name || a.symbol || mint,
    decimals: Number.isFinite(decimals) ? decimals : 0,
    mintAuthority: a.mint_authority ?? null,
    freezeAuthority: a.freeze_authority ?? null,
    honeypot: a.is_honeypot ?? null,
  };
}

export function mapLiquidity(json: any, sinceSec: number): LiquiditySums {
  const events = (json?.data ?? []).map((e: any) => ({
    ts: Math.floor(Date.parse(e.attributes?.block_timestamp) / 1000),
    kind: e.attributes?.kind as string,
    volumeUsd: num(e.attributes?.volume_in_usd) || 0,
  }));
  const hour = events.filter((e: { ts: number }) => Number.isFinite(e.ts) && e.ts >= sinceSec);
  const sum = (kind: string) => hour.filter((e: { kind: string }) => e.kind === kind).reduce((a: number, e: { volumeUsd: number }) => a + e.volumeUsd, 0);
  return { addedUsd: sum("add"), removedUsd: sum("remove"), removeEvents: hour.filter((e: { kind: string }) => e.kind === "remove").length };
}

export function mapWalletBalances(json: any): WalletHolding[] {
  const list: any[] = json?.data?.attributes?.balances ?? [];
  return list
    .map((b) => {
      const decimals = num(b.decimals);
      const bal = b.balance !== null && b.balance !== undefined ? num(b.balance) : num(b.balance_raw) / 10 ** decimals;
      return {
        mint: String(b.address ?? ""),
        symbol: b.symbol ?? "?",
        name: b.name ?? b.symbol ?? b.address,
        decimals: Number.isFinite(decimals) ? decimals : 0,
        balance: Number.isFinite(bal) ? bal : 0,
        priceUsd: Number.isFinite(num(b.price_usd)) ? num(b.price_usd) : null,
        valueUsd: Number.isFinite(num(b.value_usd)) ? num(b.value_usd) : null,
      };
    })
    .filter((b) => b.mint && b.balance > 0 && (b.valueUsd ?? 0) > 1);
}

/**
 * Who traded the pool and when, for the volume concentration check. The page is complete when
 * CoinGecko returned no next cursor, as the website's adapter reads it.
 */
/** The largest single trade, in USD, at or after `sinceSec`. Null when none in the window carries a USD value. */
export function largestTradeUsd(json: any, sinceSec: number): number | null {
  let largest: number | null = null;
  for (const t of json?.data ?? []) {
    const a = t.attributes ?? {};
    const ts = Math.floor(Date.parse(a.block_timestamp) / 1000);
    const usd = num(a.volume_in_usd);
    // GeckoTerminal marks wash and mispriced trades `is_anomalous`; they are not evidence of a dump.
    if (a.is_anomalous === true || !Number.isFinite(ts) || ts < sinceSec || !Number.isFinite(usd) || usd <= 0) continue;
    if (largest === null || usd > largest) largest = usd;
  }
  return largest;
}

export function mapTraderTrades(json: any): PoolTrades {
  const trades: PoolTrades["trades"] = [];
  for (const t of json?.data ?? []) {
    const a = t.attributes ?? {};
    const ts = Math.floor(Date.parse(a.block_timestamp) / 1000);
    if (a.tx_from_address && Number.isFinite(ts)) trades.push({ ts, trader: String(a.tx_from_address) });
  }
  return { trades, complete: !json?.meta?.next_cursor };
}

/** Net token change for holders who traded this pool in the window. One CoinGecko call, not one per wallet. */
export function holderNetFromTrades(json: any, mint: string, holders: Holder[]): Record<string, number> {
  const watch = new Set(holders.map((h) => h.address));
  const net: Record<string, number> = {};
  for (const t of json?.data ?? []) {
    const a = t.attributes ?? {};
    const trader = String(a.tx_from_address ?? "");
    if (!watch.has(trader)) continue;
    const fromIsToken = a.from_token_address === mint;
    const amount = num(fromIsToken ? a.from_token_amount : a.to_token_amount);
    if (!Number.isFinite(amount)) continue;
    const sell = a.kind === "sell" || (fromIsToken && a.kind !== "buy");
    net[trader] = (net[trader] ?? 0) + (sell ? -amount : amount);
  }
  return net;
}

export class CoinGecko {
  private cache = new Map<string, { at: number; body: unknown }>();

  constructor(
    private readonly opts: {
      apiKey: string;
      baseUrl: string;
      keyHeader: string;
      fetch: FetchLike;
      ttlMs?: number;
      /** Called only when the response is not already cached. Throw to stop the call. */
      onFetch?: () => void;
      /** The clock the cache ages by. */
      now?: () => number;
    },
  ) {}

  private now(): number {
    return (this.opts.now ?? Date.now)();
  }

  get configured(): boolean {
    return this.opts.apiKey.length > 0;
  }

  private url(path: string, params: Record<string, string | number | undefined>): string {
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") clean[k] = String(v);
    const qs = new URLSearchParams(clean).toString();
    return `${this.opts.baseUrl}${path}${qs ? `?${qs}` : ""}`;
  }

  /** When CoinGecko answered this exact request, from the cache. Null when it was never answered. */
  fetchedAt(path: string, params: Record<string, string | number | undefined>): string | null {
    const hit = this.cache.get(this.url(path, params));
    return hit ? new Date(hit.at).toISOString() : null;
  }

  async get(path: string, params: Record<string, string | number | undefined>, ttlMs = this.opts.ttlMs ?? 60_000): Promise<unknown> {
    if (!this.configured) throw new CoinGeckoError("COINGECKO_API_KEY is not set on the proxy", 503);
    const url = this.url(path, params);
    const hit = this.cache.get(url);
    if (hit && this.now() - hit.at < ttlMs) return hit.body;
    this.opts.onFetch?.();
    const res = await this.opts.fetch(url, { headers: { [this.opts.keyHeader]: this.opts.apiKey, accept: "application/json" } });
    if (res.status === 404) throw new CoinGeckoError(`CoinGecko has no data for ${path}`, 404);
    if (res.status === 429) throw new CoinGeckoError("CoinGecko rate limit. Try again in a minute.", 429);
    if (res.status >= 400) throw new CoinGeckoError(`CoinGecko ${res.status} on ${path}`, res.status);
    this.cache.set(url, { at: this.now(), body: res.body });
    return res.body;
  }
}
