import { createRun, listRuns } from "@steward/engine";
import { handle, ok, rateLimit } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = handle(async (req: Request) => {
  await rateLimit(req, "runs", 20, 10 * 60_000);
  const { scanId, mandate, ruleText, parsedBy } = await req.json();
  const { runId, ownerToken } = await createRun({ scanId: String(scanId), mandate, ruleText: String(ruleText ?? ""), parsedBy: String(parsedBy ?? "user") });
  return ok({ runId, ownerToken });
});

export const GET = handle(async () => ok({ runs: await listRuns(50) }));
