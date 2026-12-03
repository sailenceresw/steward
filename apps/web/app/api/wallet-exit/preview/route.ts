import { previewWalletExit } from "@steward/engine";
import { handle, ok, rateLimit } from "@/lib/api";
import { walletExitInput } from "@/lib/wallet-exit-input";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Plans every chosen token with the wallet's limits, in exit order. Nothing is written. */
export const POST = handle(async (req: Request) => {
  await rateLimit(req, "wallet-preview", 60, 10 * 60_000);
  return ok(await previewWalletExit(walletExitInput(await req.json())));
});
