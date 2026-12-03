import { buildExitReport, recentReports } from "@steward/engine";
import { handle, ok, rateLimit, SOLANA_ADDRESS } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Builds an exit report. Streams progress lines as NDJSON, then the scan id. */
export const POST = handle(async (req: Request) => {
  await rateLimit(req, "report", 6, 10 * 60_000);
  const body = await req.json();
  const wallet = String(body.wallet ?? "").trim();
  if (!SOLANA_ADDRESS.test(wallet)) throw new Error("That is not a Solana address");
  const params = {
    maxImpactBps: Number(body.maxImpactBps) || 200,
    maxParticipationPct: Number(body.maxParticipationPct) || 10,
  };
  const maxHoldings = Math.min(Math.max(Number(body.maxHoldings) || 6, 1), 12);
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(ctrl) {
      const send = (o: unknown) => ctrl.enqueue(enc.encode(JSON.stringify(o) + "\n"));
      try {
        const report = await buildExitReport(wallet, { params, maxHoldings, progress: (msg) => send({ progress: msg }) });
        send({ done: true, scanId: report.scanId, holdings: report.holdings.length });
      } catch (err) {
        send({ error: err instanceof Error ? err.message : String(err) });
      } finally {
        ctrl.close();
      }
    },
  });
  return new Response(stream, { headers: { "content-type": "application/x-ndjson", "cache-control": "no-store" } });
});

export const GET = handle(async () => ok({ reports: await recentReports(20) }));
