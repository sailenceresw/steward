import { narrateRun } from "@steward/engine";
import { handle, ok } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

export const POST = handle(async (_req: Request, ctx: { params: Promise<{ runId: string }> }) => {
  const { runId } = await ctx.params;
  const n = await narrateRun(runId);
  return ok({ text: n.text, by: n.by, rejected: n.rejected, values: n.segments.filter((s) => s.kind === "value").map((s) => (s as { value: unknown }).value) });
});
