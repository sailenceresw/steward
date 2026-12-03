import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { StewardConfig } from "./env";

/** What one counted request learned: whether it may go ahead and, if not, how long to wait. */
export type HitResult = { allowed: boolean; retryAfterMs: number; hits: number };

/**
 * Counts requests per key in a sliding window. A refused request is not counted, so a client
 * that keeps retrying does not push its own wait further out.
 */
export interface RateStore {
  readonly kind: "memory" | "supabase";
  hit(key: string, max: number, windowMs: number): Promise<HitResult>;
}

/** One process only. Right for local work and tests; on a deploy each instance counts alone. */
export class MemoryRateStore implements RateStore {
  readonly kind = "memory" as const;
  private readonly hits = new Map<string, number[]>();

  constructor(private readonly now: () => number = Date.now) {}

  async hit(key: string, max: number, windowMs: number): Promise<HitResult> {
    const now = this.now();
    const recent = (this.hits.get(key) ?? []).filter((t) => now - t < windowMs);
    if (recent.length >= max) {
      this.hits.set(key, recent);
      return { allowed: false, retryAfterMs: Math.max(0, windowMs - (now - recent[0])), hits: recent.length };
    }
    recent.push(now);
    this.hits.set(key, recent);
    if (this.hits.size > 10_000) this.sweep(now, windowMs);
    return { allowed: true, retryAfterMs: 0, hits: recent.length };
  }

  private sweep(now: number, windowMs: number) {
    for (const [k, v] of this.hits) if (v.every((t) => now - t >= windowMs)) this.hits.delete(k);
  }
}

type RpcRow = { allowed: boolean; retry_after_ms: number; hits: number };

/**
 * Shared across every server instance. The SQL function `steward_rate_hit` (migration 0005)
 * takes a lock on the key, drops expired hits, counts and inserts in one transaction, so two
 * instances cannot both let the last request through.
 *
 * If the database cannot be reached the store falls back to counting in memory and logs it
 * once. A limiter that fails closed would take the whole demo down with the database.
 */
export class SupabaseRateStore implements RateStore {
  readonly kind = "supabase" as const;
  private readonly db: SupabaseClient;
  private readonly fallback = new MemoryRateStore();
  private warned = false;

  constructor(url: string, key: string) {
    this.db = createClient(url, key, { auth: { persistSession: false } });
  }

  async hit(key: string, max: number, windowMs: number): Promise<HitResult> {
    const { data, error } = await this.db.rpc("steward_rate_hit", { p_key: key, p_max: max, p_window_ms: windowMs });
    const row = (Array.isArray(data) ? data[0] : data) as RpcRow | null;
    if (error || !row) {
      if (!this.warned) {
        this.warned = true;
        console.warn(`[ratelimit] shared limiter unavailable, counting in memory: ${error?.message ?? "empty reply"}`);
      }
      return this.fallback.hit(key, max, windowMs);
    }
    return { allowed: row.allowed, retryAfterMs: row.retry_after_ms, hits: row.hits };
  }
}

export function createRateStore(cfg: StewardConfig): RateStore {
  if (cfg.supabaseUrl && cfg.supabaseKey) return new SupabaseRateStore(cfg.supabaseUrl, cfg.supabaseKey);
  return new MemoryRateStore();
}

const DAY_MS = 24 * 60 * 60_000;

/**
 * Requests per day across all callers, for routes that spend paid quota. These sit well under
 * the Coingecko Analyst plan's monthly calls even on a heavy judging day: a report costs about
 * 30 to 60 calls, a backtest about 20. Routes not listed have no daily cap.
 */
export const DAILY_BUDGET: Readonly<Record<string, number>> = {
  report: 150,
  backtest: 120,
  execution: 100,
  "wallet-exit": 60,
  ladder: 60,
  cleanup: 400,
  "wallet-preview": 600,
  "mcp-heavy": 60,
  analyze: 300,
  narrate: 400,
  intent: 500,
};

export type LimitCheck = {
  /** Who is asking, usually the client IP. */
  caller: string;
  bucket: string;
  max: number;
  windowMs: number;
};

export type LimitOutcome = { allowed: true } | { allowed: false; scope: "caller" | "daily"; retryAfterMs: number };

/**
 * The per-caller limit first, then the bucket's daily budget. A caller refused by their own
 * limit does not use up the shared budget.
 */
export async function checkLimit(store: RateStore, c: LimitCheck, budget: Readonly<Record<string, number>> = DAILY_BUDGET): Promise<LimitOutcome> {
  const own = await store.hit(`${c.bucket}:${c.caller}`, c.max, c.windowMs);
  if (!own.allowed) return { allowed: false, scope: "caller", retryAfterMs: own.retryAfterMs };
  const daily = budget[c.bucket];
  if (daily === undefined) return { allowed: true };
  const all = await store.hit(`daily:${c.bucket}`, daily, DAY_MS);
  if (!all.allowed) return { allowed: false, scope: "daily", retryAfterMs: all.retryAfterMs };
  return { allowed: true };
}

/** Plain-English refusal for the API to send back. */
export function refusalMessage(o: Extract<LimitOutcome, { allowed: false }>): string {
  const secs = Math.max(1, Math.ceil(o.retryAfterMs / 1000));
  if (o.scope === "caller") return `Too many requests. Try again in ${secs} seconds.`;
  const hours = Math.max(1, Math.round(secs / 3600));
  return `The public demo has used today's data budget for this action. Stored reports, runs and results still work. It resets in about ${hours} hour${hours === 1 ? "" : "s"}, or run Steward locally with your own key.`;
}
