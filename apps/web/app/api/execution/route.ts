import { buildExecutionReport } from "@steward/engine";
import { handle, ok, rateLimit, SOLANA_ADDRESS } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Scores a wallet's swaps from the last 30 days against the market price in the same pool. */
export const GET = handle(async (req: Request) => {
  const url = new URL(req.url);
  const wallet = String(url.searchParams.get("wallet") ?? "").trim();
  if (!SOLANA_ADDRESS.test(wallet)) throw new Error("That is not a Solana address");
  await rateLimit(req, "execution", 6, 10 * 60_000);
  const days = Number(url.searchParams.get("days")) || 30;
  return ok(await buildExecutionReport(wallet, { days }));
});
