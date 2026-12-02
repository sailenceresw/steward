import { derive, type HoldingReport, type Sourced } from "@steward/core";
import { getAdapters } from "@steward/adapters";
import { analyzeHolding, exitReportNarration, narrate, runNarration, type AnalystResult, type Narration } from "@steward/agents";
import { holderFlows, getReport } from "./report";
import { loadRun } from "./runner";

export async function narrateReport(scanId: string): Promise<Narration> {
  const report = await getReport(scanId);
  if (!report) throw new Error("Exit report not found");
  return narrate(exitReportNarration(report));
}

export async function narrateRun(runId: string): Promise<Narration> {
  const s = await loadRun(runId);
  if (!s.plan || !s.context) throw new Error("Run has no plan");
  const at = s.lastTickAt ?? s.createdAt ?? new Date(0).toISOString();
  const fillVals = s.fills.flatMap((f) => f.values ?? []);
  const mk = (fn: string, value: number, unit: Sourced<unknown>["unit"], label: string) => derive(fn, value, fillVals, at, { unit, label, key: runId });
  const withBench = s.fills.filter((f) => f.benchmark);
  const withImpact = s.fills.filter((f) => f.realizedImpactBps !== null);
  const status = s.finished ? `finished (${s.finished.reason})` : s.killSwitch ? "stopped by the kill switch" : s.paused ? "paused" : "running";
  return narrate(
    runNarration({
      symbol: s.context.symbol,
      status,
      sold: mk("run.sold", s.soldTokens, "tokens", "Tokens sold"),
      target: mk("run.target", s.plan.targetTokens, "tokens", "Tokens to sell"),
      proceeds: mk("run.proceeds", s.proceedsUsd, "usd", "Proceeds"),
      fills: mk("run.fills", s.fills.length, "count", "Fills"),
      blocks: mk("run.blocks", s.guardLog.filter((g) => !g.result.pass).length, "count", "Guard blocks"),
      avgBenchmarkBps: withBench.length
        ? mk("run.avgBenchmark", withBench.reduce((x, f) => x + f.benchmark!.bps, 0) / withBench.length, "bps", "Average fill vs market")
        : null,
      avgImpactErrorBps: withImpact.length
        ? mk("run.avgImpactError", withImpact.reduce((x, f) => x + Math.abs(f.realizedImpactBps! - f.expectedImpactBps), 0) / withImpact.length, "bps", "Average impact estimate error")
        : null,
    }),
  );
}

/** Runs the analyst agent on one holding, with read-only Coingecko tools bound to this token. */
export async function analyze(scanId: string, mint: string): Promise<AnalystResult & { holding: HoldingReport }> {
  const a = getAdapters();
  const report = await getReport(scanId);
  const h = report?.holdings.find((x) => x.mint === mint);
  if (!h) throw new Error("Holding not found in this report");
  const at = new Date().toISOString();
  const result = await analyzeHolding(h, {
    topHolderTrades: async () => {
      const holders = await a.coingecko.topHolders(mint, 20);
      const pools = await a.coingecko.tokenPools(mint);
      const flows = await holderFlows(a, mint, holders, new Set(pools.map((p) => p.address)), at);
      return flows.perHolder;
    },
    liquidityEvents: async () => {
      if (!h.poolAddress) return [];
      const ev = await a.coingecko.liquidityEvents(h.poolAddress, 2);
      if (!ev) return [];
      const weekAgo = Date.now() / 1000 - 7 * 86400;
      const recent = ev.value.filter((e) => e.ts >= weekAgo);
      const added = recent.filter((e) => e.kind === "add").reduce((x, e) => x + e.volumeUsd, 0);
      const removed = recent.filter((e) => e.kind === "remove").reduce((x, e) => x + e.volumeUsd, 0);
      return [
        derive("liquidity.added7d", added, [ev], at, { unit: "usd", label: "Liquidity added, 7 days", key: mint }),
        derive("liquidity.removed7d", removed, [ev], at, { unit: "usd", label: "Liquidity removed, 7 days", key: mint }),
        derive("liquidity.events7d", recent.length, [ev], at, { unit: "count", label: "Liquidity events, 7 days", key: mint }),
      ];
    },
    coinInsights: async () => {
      if (!h.coingeckoCoinId) return [];
      const ins = await a.coingecko.insights(h.coingeckoCoinId);
      return ins.value.slice(0, 5).map((x, i) => ({ ...ins, id: `${ins.id.slice(0, 8)}i${i}`, value: `${x.title}: ${x.description}`, label: `Coin insight, ${x.posted_at.slice(0, 10)}` }));
    },
  });
  return { ...result, holding: h };
}
