import { confirmLive, withRunAlerts } from "@steward/engine";
import { originOf } from "@/lib/actions";
import { getAdapters } from "@steward/adapters";
import { handle, ok, requireRunOwner } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** Receives the transaction the user signed in Phantom. The server never sees a private key. */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ runId: string }> }) => {
  if (!getAdapters().config.enableLive) throw new Error("Live mode is turned off on this server");
  const { runId } = await ctx.params;
  await requireRunOwner(req, runId);
  const { signedTransaction } = await req.json();
  if (typeof signedTransaction !== "string" || signedTransaction.length < 100) throw new Error("Missing signed transaction");
  const r = await withRunAlerts(runId, originOf(req), () => confirmLive(runId, signedTransaction));
  return ok({ note: r.note, state: r.state });
});
