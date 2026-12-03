import { analyze } from "@steward/engine";
import { handle, ok, rateLimit } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export const POST = handle(async (req: Request, ctx: { params: Promise<{ scanId: string }> }) => {
  await rateLimit(req, "analyze", 20, 10 * 60_000);
  const { scanId } = await ctx.params;
  const { mint } = await req.json();
  const r = await analyze(scanId, String(mint));
  return ok({ notes: r.notes, evidence: r.evidence, by: r.by, toolsUsed: r.toolsUsed, rejected: r.rejected });
});
