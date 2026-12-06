import { confirmAllowance, confirmRevoke, prepareAllowance, prepareRevoke } from "@steward/engine";
import { handle, ok, requireRunOwner } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const ACTIONS = ["prepare_approve", "confirm_approve", "prepare_revoke", "confirm_revoke"] as const;

/**
 * Allowance preview. The wallet signs every approve and revoke itself; this route only builds the
 * unsigned transaction, checks the signed one is exactly that, and sends it to the allowance cluster.
 */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ runId: string }> }) => {
  const { runId } = await ctx.params;
  await requireRunOwner(req, runId);
  const body = await req.json();
  const action = body?.action;
  if (!ACTIONS.includes(action)) throw new Error("Unknown action");
  const mint = typeof body.mint === "string" && body.mint.trim() ? body.mint.trim() : null;
  const signed = typeof body.signedTransaction === "string" ? body.signedTransaction : "";
  if ((action === "confirm_approve" || action === "confirm_revoke") && signed.length < 100) throw new Error("Missing signed transaction");
  switch (action) {
    case "prepare_approve":
      return ok(await prepareAllowance(runId, mint));
    case "confirm_approve":
      return ok({ state: await confirmAllowance(runId, signed, mint), note: "Allowance approved. The executor checks every sale against it." });
    case "prepare_revoke":
      return ok(await prepareRevoke(runId));
    default:
      return ok({ state: await confirmRevoke(runId, signed), note: "Allowance revoked." });
  }
});
