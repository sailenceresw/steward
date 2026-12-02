// Backtest one token, a list, or a sample that includes collapsed tokens.
// Usage: pnpm backtest --mint <mint> [--usd 5000] [--days 7] [--hours 72]
//        pnpm backtest --sample [--dead 10] [--json out.json]
import "./_env";
import { writeFileSync } from "node:fs";
import { backtestSample, runBacktest, type BacktestReport } from "@steward/engine";

const args = process.argv.slice(2);
const val = (k: string) => (args.includes(k) ? args[args.indexOf(k) + 1] : undefined);
const usd = Number(val("--usd")) || 5000;
const days = Number(val("--days")) || 7;
const hours = Number(val("--hours")) || 72;

let targets: Array<{ mint: string; symbol: string; band: string }>;
if (args.includes("--sample")) {
  targets = await backtestSample(3, Number(val("--dead")) || 10);
  console.log(`Sample: ${targets.length} tokens (${targets.filter((t) => t.band === "dead").length} collapsed)`);
} else if (val("--mint")) {
  targets = val("--mint")!.split(",").map((m) => ({ mint: m, symbol: m.slice(0, 6), band: "" }));
} else {
  console.log("Pass --mint <mint> or --sample");
  process.exit(1);
}

const results: Array<{ t: (typeof targets)[number]; r?: BacktestReport; error?: string }> = [];
for (const t of targets) {
  try {
    const r = await runBacktest({ mint: t.mint, positionUsd: usd, startDaysAgo: days, deadlineHours: hours });
    results.push({ t, r });
    const s = Object.fromEntries(r.strategies.map((x) => [x.name, x]));
    console.log(
      `${(t.symbol || r.symbol).padEnd(10)} ${t.band.padEnd(10)} sell-all ${s.sell_all_now.totalUsd.toFixed(0).padStart(8)}  plan ${s.steward_plan.totalUsd.toFixed(0).padStart(8)} (${s.steward_plan.vsSellAllBps.toFixed(0)} bps)  hold ${s.hold.totalUsd.toFixed(0).padStart(8)}  depth: ${r.depthSource}`,
    );
  } catch (e) {
    results.push({ t, error: (e as Error).message });
    console.log(`${t.symbol.padEnd(10)} ${t.band.padEnd(10)} skipped: ${(e as Error).message}`);
  }
}
const ok = results.filter((x) => x.r);
const beat = ok.filter((x) => {
  const s = Object.fromEntries(x.r!.strategies.map((y) => [y.name, y]));
  return s.steward_plan.totalUsd > s.sell_all_now.totalUsd;
}).length;
console.log(`\nAll figures are estimates. Plan beat selling all at once on ${beat} of ${ok.length} tokens.`);
if (val("--json")) writeFileSync(val("--json")!, JSON.stringify(results, null, 2));
