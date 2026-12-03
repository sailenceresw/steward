import { notFound } from "next/navigation";
import { loadRun, runPriceCandles, telegramLink } from "@steward/engine";
import { loadConfig } from "@steward/adapters";
import { RunView } from "@/components/run-view";

export const dynamic = "force-dynamic";
export const metadata = { title: "Exit run" };

export default async function RunPage({ params }: { params: Promise<{ runId: string }> }) {
  const { runId } = await params;
  const state = await loadRun(runId).catch(() => null);
  if (!state) notFound();
  const prices = await runPriceCandles(state).catch(() => null);
  return <RunView initial={state} liveEnabled={loadConfig().enableLive} alertsLink={telegramLink({ kind: "run", runId })} prices={prices} />;
}
