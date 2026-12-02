import type { ExitReport, Sourced } from "@steward/core";
import type { NarrationInput } from "./narrator";

const ph = (v: Sourced<unknown>) => `{{v:${v.id}}}`;

/** Template exit report text. Every figure is a placeholder. */
export function exitReportNarration(r: ExitReport): NarrationInput {
  const values: Sourced<unknown>[] = [r.totals.marked, r.totals.realisable];
  const parts: string[] = [
    `Across the holdings checked, the wallet is marked at ${ph(r.totals.marked)}, but selling each position in one go would bring in about ${ph(r.totals.realisable)}.`,
  ];
  const top = [...r.holdings].sort((a, b) => b.values.marked.value - a.values.marked.value).slice(0, 3);
  for (const h of top) {
    const v = h.values;
    values.push(v.marked, v.realisable, v.daysToExit);
    let s = `${h.symbol} is marked at ${ph(v.marked)}`;
    s += v.realisable.value !== null ? ` and would sell for ${ph(v.realisable)} all at once` : ` and has no Jupiter route for the full size`;
    s += v.daysToExit.value !== null ? `; a clean exit at your limits takes ${ph(v.daysToExit)}.` : `; current volume gives no clean exit at your limits.`;
    parts.push(s);
    if (h.holderAlarm && v.holderDelta) {
      values.push(v.holderDelta);
      parts.push(`Top holders of ${h.symbol} are cutting their share (${ph(v.holderDelta)} over the past week).`);
    }
  }
  return {
    kind: "exit_report",
    values,
    facts: r.holdings.map((h) => `${h.symbol}: ${h.flags.map((f) => f.text).join("; ") || "no flags"}`),
    allowWords: r.holdings.map((h) => h.symbol),
    fallback: parts.join(" "),
  };
}

export type RunNarrationValues = {
  symbol: string;
  status: string;
  sold: Sourced<number>;
  target: Sourced<number>;
  proceeds: Sourced<number>;
  fills: Sourced<number>;
  blocks: Sourced<number>;
  avgBenchmarkBps: Sourced<number> | null;
  avgImpactErrorBps: Sourced<number> | null;
};

/** Template fill report text. */
export function runNarration(v: RunNarrationValues): NarrationInput {
  const values: Sourced<unknown>[] = [v.sold, v.target, v.proceeds, v.fills, v.blocks];
  const parts = [
    `The ${v.symbol} exit is ${v.status}. It has sold ${ph(v.sold)} of ${ph(v.target)} tokens for ${ph(v.proceeds)} across ${ph(v.fills)} fills.`,
  ];
  if (v.avgBenchmarkBps) {
    values.push(v.avgBenchmarkBps);
    parts.push(`On average each fill landed ${ph(v.avgBenchmarkBps)} against the volume-weighted pool price around the time of the fill.`);
  }
  if (v.avgImpactErrorBps) {
    values.push(v.avgImpactErrorBps);
    parts.push(`Realised impact differed from the plan's estimate by ${ph(v.avgImpactErrorBps)} on average.`);
  }
  parts.push(`The guard chain blocked ${ph(v.blocks)} tranche attempts.`);
  return { kind: "fill_report", values, facts: [`status: ${v.status}`], allowWords: [v.symbol], fallback: parts.join(" ") };
}
