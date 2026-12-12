/** What the network says about a signed swap. Null when it has not seen it. */
export type SwapStatus = { err: unknown; confirmationStatus?: string | null } | null;

/**
 * landed: the swap is confirmed. failed: it reached the chain and was rejected there, so nothing was sold.
 * dropped: it never reached the chain and is too old to still do so. waiting: too early to say.
 */
export type SwapVerdict = "landed" | "failed" | "dropped" | "waiting";

/** A signed transaction can only land for about 90 seconds. Well past that, one nobody has seen never will. */
export const SWAP_EXPIRES_MS = 5 * 60_000;

export function swapVerdict(status: SwapStatus, ageMs: number): SwapVerdict {
  if (!status) return ageMs >= SWAP_EXPIRES_MS ? "dropped" : "waiting";
  // A status that is only processed can still be rolled back, whether it passed or failed.
  if (status.confirmationStatus !== "confirmed" && status.confirmationStatus !== "finalized") return "waiting";
  return status.err ? "failed" : "landed";
}
