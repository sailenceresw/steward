import { getAdapters } from "@steward/adapters";
import { ApiError, handle, ok, rateLimit, SOLANA_ADDRESS } from "@/lib/api";
import { assertCleanupTransaction } from "@/lib/cleanup-tx";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Relays a close transaction the wallet signed, then waits up to about 30 seconds for it to
 * confirm. Only close-account transactions that pay the signing wallet are accepted.
 */
export const POST = handle(async (req: Request) => {
  await rateLimit(req, "cleanup-send", 20, 10 * 60_000);
  const { wallet, signedTransaction } = await req.json().catch(() => ({}));
  if (typeof wallet !== "string" || !SOLANA_ADDRESS.test(wallet)) throw new ApiError(400, "That is not a Solana address");
  if (typeof signedTransaction !== "string" || signedTransaction.length > 4000) throw new ApiError(400, "Missing signed transaction");
  try {
    assertCleanupTransaction(signedTransaction, wallet);
  } catch (err) {
    throw new ApiError(400, (err as Error).message);
  }
  const rpc = getAdapters().solana;
  const signature = await rpc.sendSigned(signedTransaction);
  for (let i = 0; i < 15; i++) {
    const st = await rpc.signatureStatus(signature).catch(() => null);
    if (st?.err) return ok({ signature, status: "failed", error: JSON.stringify(st.err) });
    if (st?.confirmationStatus === "confirmed" || st?.confirmationStatus === "finalized") return ok({ signature, status: st.confirmationStatus });
    await new Promise((r) => setTimeout(r, 2000));
  }
  return ok({ signature, status: "sent, not yet confirmed" });
});
