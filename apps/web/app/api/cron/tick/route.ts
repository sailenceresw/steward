import { tickAll } from "@steward/engine";
import { getAdapters } from "@steward/adapters";
import { handle, ok } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Hourly tick for every open run. Called by Supabase cron, Vercel cron or `pnpm ticker`. */
async function run(req: Request) {
  const secret = getAdapters().config.cronSecret;
  const given = req.headers.get("x-cron-secret") ?? req.headers.get("authorization")?.replace(/^Bearer /, "");
  if (!secret || given !== secret) return ok({ error: "unauthorized" }, 401);
  return ok({ results: await tickAll() });
}

export const GET = handle(run);
export const POST = handle(run);
