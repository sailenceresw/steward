import { NextResponse } from "next/server";
import { assertRunOwner, loadRun } from "@steward/engine";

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
      const message = err instanceof Error ? err.message : String(err);
      const status = err instanceof ApiError ? err.status : 400;
      if (status >= 500 || status === 400) console.error("[api]", message);
      return NextResponse.json({ error: message }, { status });
    }
  };
}

export const SOLANA_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

const hits = new Map<string, number[]>();

/**
 * Per-address limit for routes that spend the Coingecko, Jupiter or Anthropic quota. It is kept
 * in memory, so each server instance counts on its own; a Vercel firewall rate limit rule gives
 * one limit across instances.
 */
export function rateLimit(req: Request, bucket: string, max: number, windowMs: number): void {
  const ip = req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  const key = `${bucket}:${ip}`;
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= max) {
    const wait = Math.ceil((windowMs - (now - recent[0])) / 1000);
    throw new ApiError(429, `Too many requests. Try again in ${wait} seconds.`);
  }
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 10_000) for (const [k, v] of hits) if (v.every((t) => now - t >= windowMs)) hits.delete(k);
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
