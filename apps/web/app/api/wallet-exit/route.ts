import { createWalletExit } from "@steward/engine";
import { handle, ok, rateLimit } from "@/lib/api";
import { walletExitInput } from "@/lib/wallet-exit-input";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Starts one paper run per planned token. The owner token comes back once; the browser keeps it. */
export const POST = handle(async (req: Request) => {
  await rateLimit(req, "wallet-exit", 5, 10 * 60_000);
  return ok(await createWalletExit(walletExitInput(await req.json())));
});
