import { checkWatches, sendWeeklyBriefs, tickAll, withRunAlerts } from "@steward/engine";
import { originOf } from "@/lib/actions";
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
  const origin = originOf(req);
  const results = await tickAll((runId, fn) => withRunAlerts(runId, origin, fn));
  // A watch failure must not hide the tick results.
  const watch = await checkWatches(origin).catch((err) => ({ error: (err as Error).message }));
  const briefs = await sendWeeklyBriefs(origin).catch((err) => ({ error: (err as Error).message }));
  return ok({ results, watch, briefs });
}

export const GET = handle(run);
export const POST = handle(run);
