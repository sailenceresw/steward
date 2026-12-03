// How fast exits close on new StonkFun tokens. Writes the file the Results page reads.
// Usage: pnpm launch-study [--days 30] [--max 60] [--usd 1000] [--share 10] [--window 24]
// StonkFun supplies the list of graduated launches; every number comes from Coingecko pool candles.
import "./_env";
import { mkdirSync, writeFileSync } from "node:fs";
import { runLaunchStudy } from "@steward/engine";

const args = process.argv.slice(2);
const val = (k: string) => (args.includes(k) ? Number(args[args.indexOf(k) + 1]) : undefined);
const out = "apps/web/data/launch-study.json";

const study = await runLaunchStudy({
  days: val("--days"),
  maxTokens: val("--max"),
  positionUsd: val("--usd"),
  participationPct: val("--share"),
  windowHours: val("--window"),
  progress: (m) => console.log(m),
});
mkdirSync("apps/web/data", { recursive: true });
writeFileSync(out, JSON.stringify(study, null, 2) + "\n");
const s = study.summary;
console.log(`\nWrote ${out}: ${s.tokens} tokens, ${study.skipped.length} skipped`);
console.log(`Never had a clean exit: ${s.neverOpen}. Closed within 24 h: ${s.closedWithin.h24}, 72 h: ${s.closedWithin.h72}, 7 days: ${s.closedWithin.d7}. Still open: ${s.stillOpen}.`);
