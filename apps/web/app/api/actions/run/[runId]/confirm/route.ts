import { confirmBlink, withRunAlerts } from "@steward/engine";
import { ApiError, rateLimit, SOLANA_ADDRESS } from "@/lib/api";
import { actionJson, actionOptions, handleAction, originOf } from "@/lib/actions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export const OPTIONS = actionOptions;

/** The Blink client posts here after the wallet sent the transaction. */
export const POST = handleAction(async (req: Request, ctx: { params: Promise<{ runId: string }> }) => {
  await rateLimit(req, "blink-confirm", 20, 60_000);
  const { runId } = await ctx.params;
  const { account, signature } = await req.json().catch(() => ({}));
  if (typeof account !== "string" || !SOLANA_ADDRESS.test(account)) throw new ApiError(400, "Missing wallet account");
  if (typeof signature !== "string" || !/^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(signature)) throw new ApiError(400, "Missing transaction signature");
  const r = await withRunAlerts(runId, originOf(req), () => confirmBlink(runId, account, signature));
  return actionJson({
    type: "completed",
    icon: `${originOf(req)}/api/actions/run/${runId}/icon`,
    title: r.state.context ? `${r.state.context.symbol} exit · Steward` : "Steward",
    description: r.note ?? "Recorded.",
    label: "Done",
  });
});
