// Writes the backtest table into docs/WEB.md from apps/web/data/results.json.
// Usage: pnpm results:table   (run after pnpm results; the web test fails until the table matches)
import { readFileSync, writeFileSync } from "node:fs";
import data from "../apps/web/data/results.json";
import { resultsTable, TABLE_END, TABLE_START, type ResultsData } from "../apps/web/lib/results-table";

const path = new URL("../docs/WEB.md", import.meta.url);
const readme = readFileSync(path, "utf8");
const start = readme.indexOf(TABLE_START);
const end = readme.indexOf(TABLE_END);
if (start < 0 || end < start) throw new Error("docs/WEB.md has no results table markers");
writeFileSync(path, readme.slice(0, start) + resultsTable(data as unknown as ResultsData) + readme.slice(end + TABLE_END.length));
console.log(`Wrote the results table for ${data.rows.length} tokens.`);
