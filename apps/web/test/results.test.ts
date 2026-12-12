import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import data from "../data/results.json";
import { resultsTable, type ResultsData } from "../lib/results-table";

// The headline paragraph in docs/WEB.md quotes results.json. If the file is regenerated, this fails
// until the page says what the new file says.
const readme = readFileSync(new URL("../../../docs/WEB.md", import.meta.url), "utf8");
const kept = (usd: number) => (100 * usd) / data.params.positionUsd;
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

describe("docs/WEB.md headline matches results.json", () => {
  const crushed = data.rows.filter((r) => kept(r.sellAll.totalUsd) < 50);
  const losses = crushed.map((r) => 100 - kept(r.sellAll.totalUsd));

  it("quotes the token count, how many lost more than half, the median and the worst loss", () => {
    expect(readme).toContain(`for ${data.rows.length} long-tail Solana tokens`);
    expect(readme).toContain(`more than half of it in ${crushed.length} of them`);
    expect(readme).toContain(`a median loss of ${Math.round(median(losses))}%`);
    expect(readme).toContain(`${Math.round(Math.max(...losses))}% at worst`);
  });

  it("names the date the file was generated", () => {
    const d = new Date(data.generatedAt);
    const words = `${d.getUTCDate()} ${d.toLocaleString("en-GB", { month: "long", timeZone: "UTC" })} ${d.getUTCFullYear()}`;
    expect(readme).toContain(`generated ${words}`);
  });
});

describe("docs/WEB.md backtest table matches results.json", () => {
  it("is the table pnpm results:table writes", () => {
    expect(readme).toContain(resultsTable(data as unknown as ResultsData));
  });

  it("has a Naive DCA column and a why note on every row, including rows where Naive DCA wins", () => {
    const table = resultsTable(data as unknown as ResultsData);
    expect(table).toContain("| Naive DCA |");
    expect(table.split("\n").filter((l) => l.startsWith("| ") && !l.startsWith("| Token") && !l.startsWith("| ---"))).toHaveLength(data.rows.length);
    expect(table).toContain("Naive DCA ahead by");
    expect(table).not.toContain("{{v:");
  });
});
