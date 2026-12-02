import { narrateReport } from "@steward/engine";
import { handle, ok } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

export const POST = handle(async (_req: Request, ctx: { params: Promise<{ scanId: string }> }) => {
  const { scanId } = await ctx.params;
  const n = await narrateReport(scanId);
  return ok({ text: n.text, by: n.by, rejected: n.rejected });
});
