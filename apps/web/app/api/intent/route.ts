import { parseIntent } from "@steward/agents";
import { getReport } from "@steward/engine";
import { handle, ok, rateLimit } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Plain-English rule to a mandate, or one clarifying question. The user confirms before anything is saved. */
export const POST = handle(async (req: Request) => {
  await rateLimit(req, "intent", 30, 10 * 60_000);
  const { text, scanId, mint } = await req.json();
  if (!text || String(text).length > 500) throw new Error("Write a rule of up to 500 characters");
  const report = scanId ? await getReport(String(scanId)) : null;
  // The price lets a take-profit written as "2x" become a level, in code.
  const holdings = (report?.holdings ?? []).map((h) => ({ symbol: h.symbol, mint: h.mint, priceUsd: h.values.price.value as number }));
  return ok(await parseIntent(String(text), { holdings, selectedMint: mint ?? null }));
});
