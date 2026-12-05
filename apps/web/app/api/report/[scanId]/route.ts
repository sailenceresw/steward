import { getReport } from "@steward/engine";
import { ApiError, handle, ok } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handle(async (_req: Request, ctx: { params: Promise<{ scanId: string }> }) => {
  const { scanId } = await ctx.params;
  const report = await getReport(scanId);
  if (!report) throw new ApiError(404, "Report not found");
  return ok(report);
});
