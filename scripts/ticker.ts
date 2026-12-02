// Local stand-in for the hourly cron: ticks every open run on an interval.
// Usage: pnpm ticker [--every 60]   (seconds; default 300)
import "./_env";
import { tickAll } from "@steward/engine";

const args = process.argv.slice(2);
const every = Number(args[args.indexOf("--every") + 1]) || 300;

async function once() {
  const results = await tickAll();
  const stamp = new Date().toISOString().slice(11, 19);
  if (results.length === 0) console.log(`${stamp} no open runs`);
  for (const r of results) console.log(`${stamp} ${r.runId.slice(0, 8)} ${r.note}`);
}

console.log(`Ticking open runs every ${every}s. Only tranches whose hour has come are executed.`);
await once();
setInterval(() => void once().catch((e) => console.error(e)), every * 1000);
