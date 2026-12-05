import { kitchenSteps } from "@steward/core";
import { getAdapters } from "@steward/adapters";
import { ApiError, handle, ok } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The run's event log read into kitchen steps, for the Kitchen view. */
export const GET = handle(async (_req: Request, ctx: { params: Promise<{ runId: string }> }) => {
  const { runId } = await ctx.params;
  const events = await getAdapters().store.listRun(runId);
  if (events.length === 0) throw new ApiError(404, "Run not found");
  return ok({ steps: kitchenSteps(events) });
});
