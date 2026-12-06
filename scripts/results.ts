// Runs the backtest on a fixed sample and writes the compact file the /results page reads.
// Usage: pnpm results [--usd 10000] [--days 7] [--hours 72] [--same-tokens]
// --same-tokens reruns the tokens already in the results file instead of drawing a new sample, so a
// regenerated file can be compared with the last one.
// Every figure is an estimate made by the core backtest from Coingecko candles and today's Jupiter curve.
import "./_env";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { NAIVE_CLOSE_PCT, derive, naiveDcaNote } from "@steward/core";
import { backtestSample, runBacktest } from "@steward/engine";

const args = process.argv.slice(2);
const val = (k: string) => (args.includes(k) ? args[args.indexOf(k) + 1] : undefined);
const usd = Number(val("--usd")) || 10_000;
const days = Number(val("--days")) || 7;
const hours = Number(val("--hours")) || 72;
const out = "apps/web/data/results.json";

type Target = { mint: string; symbol: string; band: string };
const sameTokens = args.includes("--same-tokens") && existsSync(out);
/** Every token in the last file, including the ones it skipped, so they get another try. */
function previousTokens(): Target[] {
  const last = JSON.parse(readFileSync(out, "utf8")) as { rows: Target[]; skipped: Target[] };
  return [...last.rows, ...last.skipped].map((r) => ({ mint: r.mint, symbol: r.symbol, band: r.band }));
}
const targets: Target[] = sameTokens ? previousTokens() : await backtestSample(5, 5);
const generatedAt = new Date().toISOString();
console.log(`Sample: ${targets.length} tokens`);
type Totals = { totalUsd: number; [k: string]: unknown };
const rows: Array<Record<string, unknown> & { plan: Totals; naive: Totals }> = [];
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
      sellAll: { totalUsd: s.sell_all_now.totalUsd, quoted: r.sellAllQuoted },
      plan: { totalUsd: s.steward_plan.totalUsd, proceedsUsd: s.steward_plan.proceedsUsd, unsoldTokens: s.steward_plan.unsoldTokens, vsSellAllBps: s.steward_plan.vsSellAllBps },
      hold: { totalUsd: s.hold.totalUsd, vsSellAllBps: s.hold.vsSellAllBps },
      naive: {
        totalUsd: s.naive_dca.totalUsd,
        vsSellAllBps: s.naive_dca.vsSellAllBps,
        // The figure the Results table shows, as a value with its source: share of the bag kept.
        kept: derive("backtest.naiveDcaKept", (100 * s.naive_dca.totalUsd) / usd, [], generatedAt, { unit: "pct", label: "Naive DCA, share of the bag kept (estimate)", key: t.mint, estimate: true }),
      },
      vsNaive: naiveDcaNote(r, r.params.maxParticipationPct, generatedAt, t.mint),
      positionTokens: r.positionTokens,
    });
    console.log(`${(t.symbol || r.symbol).padEnd(10)} ${t.band.padEnd(10)} plan ${s.steward_plan.vsSellAllBps.toFixed(0)} bps vs sell-all, naive DCA ${s.naive_dca.vsSellAllBps.toFixed(0)} bps`);
  } catch (e) {
    skipped.push({ mint: t.mint, symbol: t.symbol, band: t.band, reason: (e as Error).message });
    console.log(`${t.symbol.padEnd(10)} skipped: ${(e as Error).message}`);
  }
}
// How often each side came out ahead, as values the Results page can show with their source.
const gap = (r: (typeof rows)[number]) => (r.plan.totalUsd / r.naive.totalUsd - 1) * 100;
const count = (fn: string, n: number, label: string) => derive(`backtest.${fn}`, n, [], generatedAt, { unit: "count", label, estimate: true });
const vsNaive = {
  stewardAhead: count("vsNaive.stewardAhead", rows.filter((r) => gap(r) >= NAIVE_CLOSE_PCT).length, "Tokens where the Steward plan beat Naive DCA"),
  naiveAhead: count("vsNaive.naiveAhead", rows.filter((r) => gap(r) <= -NAIVE_CLOSE_PCT).length, "Tokens where Naive DCA beat the Steward plan"),
  close: count("vsNaive.close", rows.filter((r) => Math.abs(gap(r)) < NAIVE_CLOSE_PCT).length, `Tokens where the two landed within ${NAIVE_CLOSE_PCT}%`),
};
console.log(`Against Naive DCA: Steward ahead ${vsNaive.stewardAhead.value}, Naive DCA ahead ${vsNaive.naiveAhead.value}, close ${vsNaive.close.value}`);
mkdirSync("apps/web/data", { recursive: true });
writeFileSync(
  out,
  JSON.stringify({ generatedAt, sample: sameTokens ? "same tokens as the previous file" : "new sample", params: { positionUsd: usd, startDaysAgo: days, deadlineHours: hours, maxImpactBps: 200, maxParticipationPct: 10 }, vsNaive, rows, skipped }, null, 2) + "\n",
);
console.log(`Wrote ${out}: ${rows.length} tokens, ${skipped.length} skipped`);
