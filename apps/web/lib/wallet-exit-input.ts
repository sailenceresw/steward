import type { WalletExitRequest } from "@steward/engine";

const clamp = (v: unknown, lo: number, hi: number, dflt: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
};

/** Reads a whole-wallet exit request from a JSON body, with the same bounds as a single-token plan. */
export function walletExitInput(body: any): WalletExitRequest {
  if (typeof body?.scanId !== "string" || !body.scanId) throw new Error("scanId is required");
  return {
    scanId: body.scanId,
    mints: Array.isArray(body.mints) ? body.mints.filter((m: unknown) => typeof m === "string").slice(0, 12) : undefined,
    sellFraction: clamp(body.sellFraction, 0.01, 1, 1),
    deadlineHours: Math.round(clamp(body.deadlineHours, 1, 720, 72)),
    maxImpactBps: Math.round(clamp(body.maxImpactBps, 10, 1000, 200)),
    maxParticipationPct: clamp(body.maxParticipationPct, 1, 50, 10),
  };
}
