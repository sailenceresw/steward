import { runBacktest } from "@steward/engine";
import { handle, ok, rateLimit, SOLANA_ADDRESS } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export const POST = handle(async (req: Request) => {
  await rateLimit(req, "backtest", 10, 10 * 60_000);
  const b = await req.json();
  if (!SOLANA_ADDRESS.test(String(b.mint ?? ""))) throw new Error("Enter a token mint address");
  const num = (x: unknown) => (x === undefined || x === null || x === "" ? undefined : Number(x));
  return ok(
    await runBacktest({
      mint: String(b.mint),
      positionUsd: num(b.positionUsd),
      startDaysAgo: num(b.startDaysAgo),
      deadlineHours: num(b.deadlineHours),
      maxImpactBps: num(b.maxImpactBps),
      maxParticipationPct: num(b.maxParticipationPct),
    }),
  );
});
