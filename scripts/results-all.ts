// Backtests every Solana token CoinGecko lists that passes a cheap screen, with the same method
// and parameters as `pnpm results`, and writes apps/web/data/results-all.json and a CSV.
// results.json and the web Results page are not touched.
//
// Usage: pnpm results:all [--max-calls 30000] [--rpm 300] [--jupiter-rpm 28] [--concurrency 4] [--limit N] [--usd 10000] [--days 7]
//                         [--hours 72] [--screen-only] [--key-expires 2026-12-31]
//
// Step 1 lists Solana mints from /coins/list?include_platform=true and reads /coins/markets for
// 250 coins a call. Step 2 runs the backtest on the coins that pass, largest market cap first.
// It checks GET /key before any work and stops unless the plan is Analyst with enough calls left.
// It stays under --rpm CoinGecko calls a minute so the live phone API keeps headroom, and stops
// cleanly at --max-calls or on Ctrl-C. Every token's raw responses go to
// data/backtest-cache/<mint>.json (git-ignored), so a stopped run continues where it left off and
// nothing is fetched twice. --concurrency tokens run at once so their calls overlap; both rate
// limits are shared, so this only changes how close the run gets to them. The key is read from
// .env and never printed.
import "./_env";
import { AsyncLocalStorage } from "node:async_hooks";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { getAdapters, RateLimiter } from "@steward/adapters";
import {
  BudgetSpent,
  CallBudget,
  isTransient,
  SKIP_NO_ANSWER,
  keyBasis,
  keyCheck,
  planExitCostPct,
  runBacktest,
  screenCoin,
  summariseAll,
  toCsv,
  type AllRow,
  type AllSkip,
  type Band,
  type KeyInfo,
  type MarketRow,
} from "@steward/engine";

const args = process.argv.slice(2);
const val = (k: string) => (args.includes(k) ? args[args.indexOf(k) + 1] : undefined);
const maxCalls = Number(val("--max-calls")) || 30_000;
const rpm = Math.min(Number(val("--rpm")) || 300, 300);
const concurrency = Math.max(1, Math.min(Number(val("--concurrency")) || 4, 8));
const limit = Number(val("--limit")) || Infinity;
const usd = Number(val("--usd")) || 10_000;
const days = Number(val("--days")) || 7;
const hours = Number(val("--hours")) || 72;
const screenOnly = args.includes("--screen-only");
// The hackathon key is valid until 31 Dec 2026.
const expires = new Date(val("--key-expires") ?? process.env.COINGECKO_KEY_EXPIRES ?? "2026-12-31T00:00:00Z");

const CACHE = "data/backtest-cache";
const OUT_JSON = "apps/web/data/results-all.json";
const OUT_CSV = "apps/web/data/results-all.csv";
const SCREEN_TTL_MS = 24 * 3_600_000;

type Raw = { json: unknown; source: unknown };
type TokenCache = { raw: Record<string, Raw>; jup: Record<string, unknown>; row?: AllRow; skip?: AllSkip };
type Target = { mint: string; symbol: string; band: Band; marketCapUsd: number | null };

const a = getAdapters();
const cg = a.coingecko;
const budget = new CallBudget(maxCalls);
// The gateway allows 450 a minute for the live app. This run takes at most 300 of the plan's 500.
Object.assign(cg, { limiter: new RateLimiter(rpm, 60_000) });
// A tested token needs 5 quotes, so Jupiter sets the pace. It allows 30 a minute without a key and 60
// with a free one (developers.jup.ag/docs/portal/rate-limits). The run stays just under either.
const jupiterMax = process.env.JUPITER_API_KEY ? 55 : 28;
const jupiterRpm = Math.min(Number(val("--jupiter-rpm")) || jupiterMax, jupiterMax);
Object.assign(a.jupiter, { limiter: new RateLimiter(jupiterRpm, 60_000) });

const realGet = cg.get.bind(cg);
/** The cache of the token whose backtest made the call. Several tokens run at once. */
const tokenStore = new AsyncLocalStorage<TokenCache>();
/** Every CoinGecko call goes through here: the token's disk cache first, then the budget. */
async function counted<T>(endpoint: string, params: Record<string, string | number | undefined>, ttlMs: number): Promise<{ json: T; source: any }> {
  const key = `${endpoint}?${new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => [k, String(v)]) as [string, string][]).toString()}`;
  const current = tokenStore.getStore();
  if (current && key in current.raw) return current.raw[key] as { json: T; source: any };
  budget.check();
  const before = cg.calls;
  const res = await realGet<T>(endpoint, params, ttlMs);
  budget.count(cg.calls - before);
  if (current) current.raw[key] = res as Raw;
  return res;
}
cg.get = counted as typeof cg.get;

const realQuote = a.jupiter.quoteSell.bind(a.jupiter);
a.jupiter.quoteSell = (async (mint: string, tokens: number, decimals: number, label?: string) => {
  const key = `${mint}:${tokens}:${decimals}`;
  const current = tokenStore.getStore();
  if (current && key in current.jup) return current.jup[key] as Awaited<ReturnType<typeof realQuote>>;
  const q = await realQuote(mint, tokens, decimals, label);
  if (current) current.jup[key] = q;
  return q;
}) as typeof a.jupiter.quoteSell;

let stopping = false;
process.on("SIGINT", () => {
  if (stopping) process.exit(130);
  stopping = true;
  console.log("\nStopping after the tokens in progress. Press Ctrl-C again to quit now.");
});

const cacheFile = (mint: string) => path.join(CACHE, `${mint}.json`);
function loadToken(mint: string): TokenCache {
  const f = cacheFile(mint);
  if (existsSync(f)) return JSON.parse(readFileSync(f, "utf8")) as TokenCache;
  return { raw: {}, jup: {} };
}
function saveToken(mint: string, t: TokenCache) {
  writeRetry(cacheFile(mint), JSON.stringify(t));
}

async function checkKey() {
  const { json } = await counted<{ plan?: string; monthly_call_credit?: number; current_remaining_monthly_calls?: number }>("/key", {}, 1);
  const info: KeyInfo = json ?? {};
  console.log(`Plan ${info.plan ?? "unknown"} · monthly_call_credit ${info.monthly_call_credit ?? "?"} · current_remaining_monthly_calls ${info.current_remaining_monthly_calls ?? "?"}`);
  const why = keyCheck(info, maxCalls, new Date(), expires);
  if (why) {
    console.error(`Not starting: ${why}.`);
    process.exit(1);
  }
  console.log(`Key accepted on ${keyBasis(info)}.`);
}

/** Step 1. Cached for a day in data/backtest-cache/_screen.json. */
async function screen(): Promise<{ listed: number; targets: Target[]; skipped: AllSkip[] }> {
  const file = path.join(CACHE, "_screen.json");
  let markets: Record<string, MarketRow> = {};
  let mints: Array<[string, string]> = [];
  if (existsSync(file)) {
    const saved = JSON.parse(readFileSync(file, "utf8")) as { at: number; mints: Array<[string, string]>; markets: Record<string, MarketRow> };
    if (Date.now() - saved.at < SCREEN_TTL_MS) ({ mints, markets } = saved);
  }
  if (!mints.length) {
    mints = [...(await cg.solanaMintsByCoinId()).entries()];
    console.log(`Listed ${mints.length} coins with a Solana mint. Reading market data, 250 a call…`);
    for (let i = 0; i < mints.length; i += 250) {
      const ids = mints.slice(i, i + 250).map(([id]) => id);
      const { json } = await counted<MarketRow[]>("/coins/markets", { vs_currency: "usd", ids: ids.join(","), per_page: 250, price_change_percentage: "7d" }, SCREEN_TTL_MS);
      for (const m of json ?? []) markets[m.id] = m;
    }
    writeFileSync(file, JSON.stringify({ at: Date.now(), mints, markets }));
  }
  const targets: Target[] = [];
  const skipped: AllSkip[] = [];
  for (const [id, mint] of mints) {
    const m = markets[id];
    const s = screenCoin(m);
    const symbol = String(m?.symbol ?? id).toUpperCase();
    if (s.pass) targets.push({ mint, symbol, band: s.band, marketCapUsd: s.marketCapUsd });
    else skipped.push({ mint, symbol, band: null, step: "screen", reason: s.reason });
  }
  targets.sort((x, y) => (y.marketCapUsd ?? -1) - (x.marketCapUsd ?? -1));
  return { listed: mints.length, targets, skipped };
}

function toRow(t: Target, r: Awaited<ReturnType<typeof runBacktest>>): AllRow {
  const s = Object.fromEntries(r.strategies.map((x) => [x.name, x]));
  const kept = (100 * s.sell_all_now.totalUsd) / usd;
  return {
    mint: t.mint,
    symbol: t.symbol || r.symbol,
    band: t.band,
    marketCapUsd: t.marketCapUsd,
    poolAddress: r.poolAddress,
    oneSwapKeptPct: kept,
    oneSwapExitCostPct: Math.max(0, 100 - kept),
    oneSwapQuoted: r.sellAllQuoted,
    planExitCostPct: planExitCostPct(r.replay),
    planSoldPct: r.positionTokens > 0 ? 100 * (1 - s.steward_plan.unsoldTokens / r.positionTokens) : 0,
    planVsSellAllBps: s.steward_plan.vsSellAllBps,
    naiveVsSellAllBps: s.naive_dca.vsSellAllBps,
    holdVsSellAllBps: s.hold.vsSellAllBps,
  };
}

/** A file can be locked for a moment by a sync client or an open editor, so try again before giving up. */
function writeRetry(file: string, text: string) {
  for (let left = 10; ; left--) {
    try {
      return writeFileSync(file, text);
    } catch (e) {
      if (left === 0) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500);
    }
  }
}

function write(listed: number, rows: AllRow[], skipped: AllSkip[], notRun: number, generatedAt: string) {
  const summary = summariseAll(listed, rows, skipped, notRun);
  const out = {
    generatedAt,
    scope: "Every Solana token on CoinGecko with trading volume and 7 days of price history, largest market cap first",
    params: { positionUsd: usd, startDaysAgo: days, deadlineHours: hours, maxImpactBps: 200, maxParticipationPct: 10 },
    run: { maxCalls, callsUsed: budget.spent, callsPerMinute: rpm },
    summary,
    rows,
    skipped,
  };
  writeRetry(OUT_JSON, JSON.stringify(out, null, 1) + "\n");
  writeRetry(OUT_CSV, toCsv(rows));
}

mkdirSync(CACHE, { recursive: true });
await checkKey();
const generatedAt = new Date().toISOString();
const { listed, targets, skipped } = await screen();
const queue = targets.slice(0, limit);
console.log(`Screen: ${listed} listed, ${targets.length} pass, ${skipped.length} skipped. Backtesting ${queue.length}, ${concurrency} at a time, at most ${rpm} CoinGecko calls and ${jupiterRpm} Jupiter quotes a minute, stop at ${maxCalls} calls.`);
if (screenOnly) process.exit(0);

// Kept by queue position, so the output order does not depend on which token finished first.
const results: Array<{ row?: AllRow; skip?: AllSkip } | undefined> = new Array(queue.length);
let next = 0;
let done = 0;
/** Tokens run in this session, not read back from the cache. */
let fresh = 0;
let budgetReached = false;

function flush() {
  const finished = results.filter((r) => r !== undefined);
  const rows = finished.flatMap((r) => (r.row ? [r.row] : []));
  const backtestSkips = finished.flatMap((r) => (r.skip ? [r.skip] : []));
  write(listed, rows, [...skipped, ...backtestSkips], queue.length - done, generatedAt);
  return { rows: rows.length, skipped: skipped.length + backtestSkips.length };
}

async function worker() {
  while (!stopping && !budgetReached) {
    const i = next++;
    if (i >= queue.length) return;
    const t = queue[i];
    const cached = loadToken(t.mint);
    let ran = false;
    if (cached.skip && isTransient(cached.skip.reason)) delete cached.skip;
    let noAnswer: AllSkip | undefined;
    if (!cached.row && !cached.skip) {
      ran = true;
      try {
        const r = await tokenStore.run(cached, () => runBacktest({ mint: t.mint, positionUsd: usd, startDaysAgo: days, deadlineHours: hours }));
        cached.row = toRow(t, r);
        console.log(`${t.symbol.padEnd(12)} ${t.band.padEnd(10)} one swap -${cached.row.oneSwapExitCostPct.toFixed(1)}%, plan ${cached.row.planExitCostPct === null ? "sold nothing" : `-${cached.row.planExitCostPct.toFixed(2)}%`}`);
      } catch (e) {
        if (e instanceof BudgetSpent) {
          // Keep what this token fetched so the next run does not pay for it again.
          saveToken(t.mint, cached);
          if (!budgetReached) console.log(`Reached --max-calls ${maxCalls}.`);
          budgetReached = true;
          return;
        }
        const reason = (e as Error).message;
        const skip: AllSkip = { mint: t.mint, symbol: t.symbol, band: t.band, step: "backtest", reason: isTransient(reason) ? SKIP_NO_ANSWER : reason };
        // Not saved when the provider failed, so the next run tries the token again.
        if (skip.reason === SKIP_NO_ANSWER) noAnswer = skip;
        else cached.skip = skip;
        console.log(`${t.symbol.padEnd(12)} skipped: ${skip.reason}`);
      }
      saveToken(t.mint, cached);
    }
    results[i] = { row: cached.row, skip: cached.skip ?? noAnswer };
    done++;
    if (ran && ++fresh % 25 === 0) flush();
  }
}

await Promise.all(Array.from({ length: concurrency }, () => worker()));
const totals = flush();
console.log(`Done ${done} of ${queue.length}: ${totals.rows} tested, ${totals.skipped} skipped (screen and backtest), ${queue.length - done} not run. ${budget.spent} CoinGecko calls. Wrote ${OUT_JSON} and ${OUT_CSV}.`);
