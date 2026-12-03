import { narrateReport } from "@steward/engine";
import { handle, ok, rateLimit } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

export const POST = handle(async (req: Request, ctx: { params: Promise<{ scanId: string }> }) => {
  await rateLimit(req, "narrate", 20, 10 * 60_000);
  const { scanId } = await ctx.params;
  const n = await narrateReport(scanId);
  return ok({ text: n.text, by: n.by, rejected: n.rejected });
});
