// Runs the backtest on a fixed sample and writes the compact file the /results page reads.
// Usage: pnpm results [--usd 10000] [--days 7] [--hours 72]
// Every figure is an estimate made by the core backtest from Coingecko candles and today's Jupiter curve.
import "./_env";
import { mkdirSync, writeFileSync } from "node:fs";
import { backtestSample, runBacktest } from "@steward/engine";

const args = process.argv.slice(2);
const val = (k: string) => (args.includes(k) ? args[args.indexOf(k) + 1] : undefined);
const usd = Number(val("--usd")) || 10_000;
const days = Number(val("--days")) || 7;
const hours = Number(val("--hours")) || 72;
const out = "apps/web/data/results.json";

const targets = await backtestSample(5, 5);
console.log(`Sample: ${targets.length} tokens`);
const rows = [];
const skipped = [];
for (const t of targets) {
  try {
    const r = await runBacktest({ mint: t.mint, positionUsd: usd, startDaysAgo: days, deadlineHours: hours });
    const s = Object.fromEntries(r.strategies.map((x) => [x.name, x]));
    rows.push({
      mint: t.mint,
      symbol: t.symbol || r.symbol,
      band: t.band,
      poolAddress: r.poolAddress,
      depthSource: r.depthSource,
      startPriceUsd: r.startPriceUsd,
      endPriceUsd: r.endPriceUsd,
      sellAll: { totalUsd: s.sell_all_now.totalUsd },
      plan: { totalUsd: s.steward_plan.totalUsd, proceedsUsd: s.steward_plan.proceedsUsd, unsoldTokens: s.steward_plan.unsoldTokens, vsSellAllBps: s.steward_plan.vsSellAllBps },
      hold: { totalUsd: s.hold.totalUsd, vsSellAllBps: s.hold.vsSellAllBps },
      positionTokens: r.positionTokens,
    });
    console.log(`${(t.symbol || r.symbol).padEnd(10)} ${t.band.padEnd(10)} plan ${s.steward_plan.vsSellAllBps.toFixed(0)} bps vs sell-all`);
  } catch (e) {
    skipped.push({ mint: t.mint, symbol: t.symbol, band: t.band, reason: (e as Error).message });
    console.log(`${t.symbol.padEnd(10)} skipped: ${(e as Error).message}`);
  }
}
mkdirSync("apps/web/data", { recursive: true });
writeFileSync(
  out,
  JSON.stringify({ generatedAt: new Date().toISOString(), params: { positionUsd: usd, startDaysAgo: days, deadlineHours: hours, maxImpactBps: 200, maxParticipationPct: 10 }, rows, skipped }, null, 2) + "\n",
);
console.log(`Wrote ${out}: ${rows.length} tokens, ${skipped.length} skipped`);
