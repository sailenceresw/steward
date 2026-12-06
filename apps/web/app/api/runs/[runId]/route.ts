import { publicRunState } from "@steward/core";
import { assertRunOwner, loadRun } from "@steward/engine";
import { handle, ok } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The run's state. Upcoming sale times are exact only for the browser that owns the run; anyone else sees the planned hour. */
export const GET = handle(async (req: Request, ctx: { params: Promise<{ runId: string }> }) => {
  const { runId } = await ctx.params;
  const s = await loadRun(runId);
  return ok(isOwner(s, req.headers.get("x-run-token")) ? s : publicRunState(s, new Date().toISOString()));
});

function isOwner(s: Awaited<ReturnType<typeof loadRun>>, token: string | null): boolean {
  if (!token || !s.ownerTokenHash) return false;
  try {
    assertRunOwner(s, token);
    return true;
  } catch {
    return false;
  }
}
