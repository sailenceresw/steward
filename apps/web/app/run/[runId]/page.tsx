import { notFound } from "next/navigation";
import { loadRun, runPriceCandles, telegramLink } from "@steward/engine";
import { getAdapters, loadConfig } from "@steward/adapters";
import { kitchenSteps, publicRunState } from "@steward/core";
import { Providers } from "@/components/providers";
import { RunView } from "@/components/run-view";

export const dynamic = "force-dynamic";
export const metadata = { title: "Exit run" };

export default async function RunPage({ params }: { params: Promise<{ runId: string }> }) {
  const { runId } = await params;
  const state = await loadRun(runId).catch(() => null);
  if (!state) notFound();
  const [prices, events] = await Promise.all([runPriceCandles(state).catch(() => null), getAdapters().store.listRun(runId).catch(() => [])]);
  return (
    <Providers>
      <RunView initial={publicRunState(state, new Date().toISOString())} liveEnabled={loadConfig().enableLive} alertsLink={telegramLink({ kind: "run", runId })} prices={prices} kitchen={kitchenSteps(events)} />
    </Providers>
  );
}
