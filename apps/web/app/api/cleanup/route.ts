import { previewCleanup } from "@steward/engine";
import { ApiError, handle, ok, rateLimit, SOLANA_ADDRESS } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** How much SOL a wallet's empty token accounts hold, read from chain now. Nothing is signed. */
export const GET = handle(async (req: Request) => {
  await rateLimit(req, "cleanup", 20, 10 * 60_000);
  const wallet = new URL(req.url).searchParams.get("wallet") ?? "";
  if (!SOLANA_ADDRESS.test(wallet)) throw new ApiError(400, "That is not a Solana address");
  return ok(await previewCleanup(wallet));
});
