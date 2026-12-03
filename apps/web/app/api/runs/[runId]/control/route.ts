import { control, withRunAlerts } from "@steward/engine";
import { originOf } from "@/lib/actions";
import { handle, ok, requireRunOwner } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ACTIONS = ["kill", "resume", "ack_alarm", "cancel_signature", "finish"] as const;

export const POST = handle(async (req: Request, ctx: { params: Promise<{ runId: string }> }) => {
  const { runId } = await ctx.params;
  await requireRunOwner(req, runId);
  const { action } = await req.json();
  if (!ACTIONS.includes(action)) throw new Error("Unknown action");
  return ok(await withRunAlerts(runId, originOf(req), () => control(runId, action)));
});
