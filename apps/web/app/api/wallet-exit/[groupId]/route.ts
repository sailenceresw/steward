import { loadWalletExit } from "@steward/engine";
import { ApiError, handle, ok } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handle(async (_req: Request, ctx: { params: Promise<{ groupId: string }> }) => {
  const { groupId } = await ctx.params;
  const g = await loadWalletExit(groupId);
  if (!g) throw new ApiError(404, "Wallet exit not found");
  return ok(g);
});
