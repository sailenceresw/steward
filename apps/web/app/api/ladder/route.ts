import { createLadder } from "@steward/engine";
import { handle, ok, rateLimit } from "@/lib/api";
import { ladderInput } from "@/lib/ladder-input";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Arms a take-profit ladder: one paper run per rung in one group. The owner token comes back once. */
export const POST = handle(async (req: Request) => {
  await rateLimit(req, "ladder", 5, 10 * 60_000);
  return ok(await createLadder(ladderInput(await req.json())));
});
