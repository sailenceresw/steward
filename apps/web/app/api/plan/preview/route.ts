import { previewPlan } from "@steward/engine";
import { handle, ok } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = handle(async (req: Request) => {
  const { scanId, mandate } = await req.json();
  const p = await previewPlan(String(scanId), mandate);
  return ok({ plan: p.plan, context: { ...p.context, evidence: undefined }, symbol: p.holding.symbol });
});
