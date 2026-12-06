import { formatValue, renderSegments, type Sourced } from "@steward/core";

/** The parts of apps/web/data/results.json the README table reads. */
export type ResultsData = {
  generatedAt: string;
  params: { positionUsd: number };
  rows: Array<{
    symbol: string;
    band: string;
    sellAll: { totalUsd: number; quoted?: boolean };
    plan: { totalUsd: number };
    naive: { totalUsd: number };
    hold: { totalUsd: number };
    vsNaive: { text: string; values: Array<{ id: string; value: unknown; unit?: string }> };
  }>;
};

export const TABLE_START = "<!-- results-table:start (pnpm results:table writes this block) -->";
export const TABLE_END = "<!-- results-table:end -->";

/** A grounded note as plain text: each {{v:id}} becomes its formatted value. */
function plain(note: ResultsData["rows"][number]["vsNaive"]): string {
  const values = new Map(note.values.map((v) => [v.id, v as unknown as Sourced<unknown>]));
  return renderSegments(note.text, values)
    .map((s) => (s.kind === "value" ? formatValue(s.value.value, s.value.unit) : s.text))
    .join("")
    .replace(/\|/g, "\\|");
}

/**
 * The README's backtest table: each way out as a share of the starting bag, with the note on why
 * Steward or Naive DCA came out ahead. Built from results.json only, so the two cannot drift apart.
 */
export function resultsTable(data: ResultsData): string {
  const pct = (usd: number) => formatValue((100 * usd) / data.params.positionUsd, "pct");
  const lines = [
    TABLE_START,
    "",
    "| Token | Market cap | One swap | Steward plan | Naive DCA | Hold | Why Steward or Naive DCA came out ahead |",
    "| --- | --- | ---: | ---: | ---: | ---: | --- |",
    ...data.rows.map(
      (r) => `| ${r.symbol} | ${r.band} | ${pct(r.sellAll.totalUsd)}${r.sellAll.quoted === false ? "*" : ""} | ${pct(r.plan.totalUsd)} | ${pct(r.naive.totalUsd)} | ${pct(r.hold.totalUsd)} | ${plain(r.vsNaive)} |`,
    ),
    "",
    `Each figure is what the $${data.params.positionUsd.toLocaleString("en-US")} bag was worth at the deadline as a share of its starting value: sale proceeds plus any unsold tokens at the last price. All figures are estimates from \`apps/web/data/results.json\` (generated ${data.generatedAt.slice(0, 10)}).`,
    "",
    "\\* Jupiter would not quote the full size, so the one-swap figure is extrapolated from its largest quote and capped at a total loss.",
    "",
    TABLE_END,
  ];
  return lines.join("\n");
}
