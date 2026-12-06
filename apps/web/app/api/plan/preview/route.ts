import { loadConfig } from "@steward/adapters";
import { previewPlan } from "@steward/engine";
import { handle, ok } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = handle(async (req: Request) => {
  const { scanId, mandate } = await req.json();
  const p = await previewPlan(String(scanId), mandate);
  // Whether starting the run will move sale times and sizes; the preview itself shows the planned ones.
  return ok({ plan: p.plan, context: { ...p.context, evidence: undefined }, symbol: p.holding.symbol, obfuscation: !!loadConfig().scheduleSecret });
});
