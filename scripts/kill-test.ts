// Day-2 kill test: does Coingecko change the exit answer that Jupiter alone gives?
import "./_env";
// Usage: pnpm kill-test [--per-band 5] [--json out.json]
import { writeFileSync } from "node:fs";
import { runKillTest } from "@steward/engine";

const args = process.argv.slice(2);
const perBand = Number(args[args.indexOf("--per-band") + 1]) || 5;
const jsonOut = args.includes("--json") ? args[args.indexOf("--json") + 1] : null;

const fmt = (n: number | null | undefined, d = 0) => (n === null || n === undefined ? "n/a" : n.toFixed(d));

const result = await runKillTest({ perBand, log: (s) => console.log(s) });

console.log("\nToken rankings (1 = easiest exit)");
console.log(
  ["band", "symbol", "impact $500", "impact $2k", "impact $10k", "days $10k", "holders 7d pp", "rank impact", "rank steward"]
    .map((h) => h.padEnd(13))
    .join(""),
);
for (const r of [...result.rows].sort((a, b) => (a.rankImpact ?? 99) - (b.rankImpact ?? 99))) {
  console.log(
    [
      r.band,
      r.symbol,
      fmt(r.impactBps.usd500),
      fmt(r.impactBps.usd2000),
      fmt(r.impactBps.usd10000),
      fmt(r.daysToExit10k, 2),
      fmt(r.holderDeltaPp, 2),
      fmt(r.rankImpact),
      fmt(r.rankSteward),
    ]
      .map((c) => String(c).slice(0, 12).padEnd(13))
      .join("") + (r.error ? ` error: ${r.error}` : ""),
  );
}

const c = result.checks;
console.log("\nPass criteria");
console.log(`${c.holderAndTrades.pass ? "PASS" : "FAIL"}  Coingecko returned holder and trade data for ${c.holderAndTrades.count} of ${result.rows.length} tokens (need 75%)`);
console.log(`${c.rankingsDiffer.pass ? "PASS" : "FAIL"}  Rankings differ for ${c.rankingsDiffer.count} tokens (need 5)`);
console.log(`${c.daysToExit.pass ? "PASS" : "FAIL"}  Days to exit computed for ${c.daysToExit.computed} of ${c.daysToExit.livePools} tokens with a live pool`);
console.log(`\nKill test: ${result.pass ? "GO" : "PIVOT to the Consumer Apps pre-swap check"}  (${result.coingeckoCalls} Coingecko calls)`);
if (jsonOut) writeFileSync(jsonOut, JSON.stringify(result, null, 2));
