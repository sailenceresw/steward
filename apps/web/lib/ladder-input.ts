import { MAX_RUNGS, type LadderRequest } from "@steward/engine";
import { SOLANA_ADDRESS } from "./api";

const num = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN);
const clamp = (v: unknown, lo: number, hi: number, dflt: number) => {
  const n = num(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
};

/** Reads a take-profit ladder from a JSON body, with the same limits as a single armed exit. */
export function ladderInput(body: any): LadderRequest {
  if (typeof body?.scanId !== "string" || !body.scanId) throw new Error("scanId is required");
  if (typeof body.mint !== "string" || !SOLANA_ADDRESS.test(body.mint)) throw new Error("mint is not a valid Solana address");
  if (!Array.isArray(body.rungs) || body.rungs.length === 0) throw new Error("add at least one rung");
  if (body.rungs.length > MAX_RUNGS) throw new Error(`a ladder has at most ${MAX_RUNGS} rungs`);
  const rungs = body.rungs.map((r: any) => ({ priceAboveUsd: num(r?.priceAboveUsd), sellPct: num(r?.sellPct) }));
  if (rungs.some((r: { priceAboveUsd: number; sellPct: number }) => !Number.isFinite(r.priceAboveUsd) || !Number.isFinite(r.sellPct))) throw new Error("every rung needs a price and a share to sell");
  const stop = num(body.stopBelowUsd);
  if (body.mode === "live") throw new Error("A ladder runs in paper mode. Arm live exits one at a time from the plan page.");
  return {
    scanId: body.scanId,
    mint: body.mint,
    rungs,
    ...(Number.isFinite(stop) && stop > 0 ? { stopBelowUsd: stop } : {}),
    watchHours: Math.round(clamp(body.watchHours, 1, 720, 336)),
    deadlineHours: Math.round(clamp(body.deadlineHours, 1, 720, 24)),
    maxImpactBps: Math.round(clamp(body.maxImpactBps, 10, 1000, 200)),
    maxParticipationPct: clamp(body.maxParticipationPct, 1, 50, 10),
    mode: "paper",
  };
}
