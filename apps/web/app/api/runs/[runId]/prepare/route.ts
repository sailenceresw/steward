import { prepareLive } from "@steward/engine";
import { handle, ok, requireRunOwner } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Live mode: reruns the guards and builds a fresh Jupiter transaction right before the user signs. */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ runId: string }> }) => {
  const { runId } = await ctx.params;
  await requireRunOwner(req, runId);
  const r = await prepareLive(runId);
  return ok({ note: r.note, state: r.state });
});
