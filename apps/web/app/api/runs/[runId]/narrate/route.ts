import { narrateRun } from "@steward/engine";
import { handle, ok, rateLimit } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

export const POST = handle(async (req: Request, ctx: { params: Promise<{ runId: string }> }) => {
  await rateLimit(req, "narrate", 20, 10 * 60_000);
  const { runId } = await ctx.params;
  const n = await narrateRun(runId);
  return ok({ text: n.text, by: n.by, rejected: n.rejected, values: n.segments.filter((s) => s.kind === "value").map((s) => (s as { value: unknown }).value) });
});
