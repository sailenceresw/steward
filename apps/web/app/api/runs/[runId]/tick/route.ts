import { tick, withRunAlerts } from "@steward/engine";
import { originOf } from "@/lib/actions";
import { handle, ok, requireRunOwner } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Runs one tick now. `force` runs the next tranche early (paper demo or the trader's choice). */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ runId: string }> }) => {
  const { runId } = await ctx.params;
  await requireRunOwner(req, runId);
  const body = await req.json().catch(() => ({}));
  const r = await withRunAlerts(runId, originOf(req), () => tick(runId, { force: !!body.force }));
  return ok({ note: r.note, state: r.state });
});
