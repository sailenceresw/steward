import { createRun, listRuns } from "@steward/engine";
import { handle, ok } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = handle(async (req: Request) => {
  const { scanId, mandate, ruleText, parsedBy } = await req.json();
  const { runId } = await createRun({ scanId: String(scanId), mandate, ruleText: String(ruleText ?? ""), parsedBy: String(parsedBy ?? "user") });
  return ok({ runId });
});

export const GET = handle(async () => ok({ runs: await listRuns(50) }));
