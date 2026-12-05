import { NextResponse } from "next/server";
import { checkLimit, getRateStore, refusalMessage } from "@steward/adapters";
import { assertRunOwner, loadRun } from "@steward/engine";
import { friendlyError } from "./errors";

export function ok(data: unknown, status = 200) {
  return NextResponse.json(data, { status });
}

/** An error with the HTTP status to answer with. Other errors answer 400. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Wraps a route so thrown errors come back as JSON with a readable message. */
export function handle<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      // Upstream failures keep their detail in the server log, not in front of the user.
      const friendly = friendlyError(raw);
      const status = err instanceof ApiError ? err.status : (friendly.status ?? 400);
      if (status >= 500 || status === 400 || (friendly.status && friendly.status !== 404)) console.error("[api]", raw);
      return NextResponse.json({ error: friendly.message }, { status });
    }
  };
}

export const SOLANA_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/** The caller's IP as Vercel reports it, or "local" in development. */
export function callerIp(req: Request): string {
  return req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
}

/**
 * Limit for routes that spend the Coingecko, Jupiter or Anthropic quota: per caller, then a
 * daily budget per route shared by every caller. On a deploy with Supabase the counts are kept
 * in the database, so every server instance sees the same numbers.
 */
export async function rateLimit(req: Request, bucket: string, max: number, windowMs: number): Promise<void> {
  const outcome = await checkLimit(getRateStore(), { caller: callerIp(req), bucket, max, windowMs });
  if (!outcome.allowed) throw new ApiError(429, refusalMessage(outcome));
}

/** Loads the run and checks the owner token sent by the browser that created it. */
export async function requireRunOwner(req: Request, runId: string) {
  const state = await loadRun(runId);
  try {
    assertRunOwner(state, req.headers.get("x-run-token"));
  } catch (err) {
    throw new ApiError(403, (err as Error).message);
  }
  return state;
}
