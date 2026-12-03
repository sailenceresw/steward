import { loadWalletExit, tick, withRunAlerts } from "@steward/engine";
import { ApiError, handle, ok, requireRunOwner } from "@/lib/api";
import { originOf } from "@/lib/actions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Ticks every open run in the group, one after another. `force` sells the next tranche of each now. */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ groupId: string }> }) => {
  const { groupId } = await ctx.params;
  const g = await loadWalletExit(groupId);
  if (!g) throw new ApiError(404, "Wallet exit not found");
  const body = await req.json().catch(() => ({}));
  const origin = originOf(req);
  const notes: Array<{ runId: string; symbol: string; note: string }> = [];
  for (const r of g.runs) {
    if (r.finished) continue;
    // Every run in the group carries the same owner token hash.
    await requireRunOwner(req, r.runId);
    try {
      const out = await withRunAlerts(r.runId, origin, () => tick(r.runId, { force: !!body.force }));
      notes.push({ runId: r.runId, symbol: r.context?.symbol ?? "?", note: out.note });
    } catch (err) {
      notes.push({ runId: r.runId, symbol: r.context?.symbol ?? "?", note: `error: ${(err as Error).message}` });
    }
  }
  return ok({ notes, state: await loadWalletExit(groupId) });
});
