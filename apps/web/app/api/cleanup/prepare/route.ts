import { cleanupBatches } from "@steward/engine";
import { ApiError, handle, ok, rateLimit, SOLANA_ADDRESS } from "@/lib/api";
import { prepareCleanup } from "@/lib/cleanup-tx";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Unsigned close transactions for the wallet to sign, each already simulated on chain. */
export const POST = handle(async (req: Request) => {
  await rateLimit(req, "cleanup", 20, 10 * 60_000);
  const { wallet } = await req.json().catch(() => ({}));
  if (typeof wallet !== "string" || !SOLANA_ADDRESS.test(wallet)) throw new ApiError(400, "That is not a Solana address");
  const batches = await cleanupBatches(wallet);
  if (batches.length === 0) throw new ApiError(422, "No empty token accounts that this wallet can close.");
  return ok({ transactions: await prepareCleanup(wallet, batches) });
});
