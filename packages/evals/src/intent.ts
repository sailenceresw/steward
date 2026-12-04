import data from "../data/intent.json";
import type { IntentContext, IntentResult } from "@steward/agents";

type Expect = Partial<{
  token: string;
  sellFraction: number;
  deadlineHours: number;
  maxImpactBps: number;
  maxParticipationPct: number;
  minPriceUsd: number;
  mode: "paper" | "live";
  triggerPriceUsd: number;
  triggerOnHolders: boolean;
  watchHours: number;
  takeProfitUsd: number;
  trailingPct: number;
  triggerOnDev: boolean;
  question: boolean;
}>;

export type IntentCase = { text: string; selectedSymbol?: string; expect: Expect };
export const intentCases = data.cases as IntentCase[];
export const intentHoldings = data.holdings;

export function contextFor(c: IntentCase): IntentContext {
  const sel = c.selectedSymbol ? data.holdings.find((h) => h.symbol === c.selectedSymbol)?.mint : null;
  return { holdings: data.holdings, selectedMint: sel ?? null };
}

/** Compares a parse to the expected fields. Defaults apply to fields the case does not name. */
export function scoreIntent(c: IntentCase, r: IntentResult): string[] {
  const e = c.expect;
  if (e.question) return r.kind === "question" ? [] : ["expected a clarifying question"];
  if (r.kind !== "mandate") return [`expected a mandate, got question: ${r.question}`];
  const m = r.mandate;
  const errs: string[] = [];
  const mint = data.holdings.find((h) => h.symbol === e.token)?.mint;
  if (e.token && m.tokenMint !== mint) errs.push(`token ${m.tokenMint} != ${e.token}`);
  const near = (a: number | undefined, b: number, tol = 0.001) => a !== undefined && Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));
  if (!near(m.sellFraction, e.sellFraction ?? 1, 0.002)) errs.push(`sellFraction ${m.sellFraction} != ${e.sellFraction ?? 1}`);
  if (e.deadlineHours !== undefined && !near(m.deadlineHours, e.deadlineHours)) errs.push(`deadlineHours ${m.deadlineHours} != ${e.deadlineHours}`);
  if (!near(m.maxImpactBps, e.maxImpactBps ?? 200)) errs.push(`maxImpactBps ${m.maxImpactBps} != ${e.maxImpactBps ?? 200}`);
  if (!near(m.maxParticipationPct, e.maxParticipationPct ?? 10)) errs.push(`maxParticipationPct ${m.maxParticipationPct} != ${e.maxParticipationPct ?? 10}`);
  if (e.minPriceUsd !== undefined ? !near(m.minPriceUsd, e.minPriceUsd) : m.minPriceUsd !== undefined) errs.push(`minPriceUsd ${m.minPriceUsd} != ${e.minPriceUsd}`);
  if ((e.mode ?? "paper") !== m.mode) errs.push(`mode ${m.mode} != ${e.mode ?? "paper"}`);
  const tr = m.trigger;
  // Trigger prices can be tiny, so compare them relative to their size.
  const rel = (a: number | undefined, b: number) => a !== undefined && Math.abs(a - b) <= 1e-3 * Math.abs(b);
  if (e.triggerPriceUsd !== undefined ? !rel(tr?.priceBelowUsd, e.triggerPriceUsd) : tr?.priceBelowUsd !== undefined) errs.push(`trigger price ${tr?.priceBelowUsd} != ${e.triggerPriceUsd}`);
  if (e.takeProfitUsd !== undefined ? !rel(tr?.priceAboveUsd, e.takeProfitUsd) : tr?.priceAboveUsd !== undefined) errs.push(`take profit ${tr?.priceAboveUsd} != ${e.takeProfitUsd}`);
  if (e.trailingPct !== undefined ? !near(tr?.trailingPct, e.trailingPct) : tr?.trailingPct !== undefined) errs.push(`trailing ${tr?.trailingPct} != ${e.trailingPct}`);
  if (!!e.triggerOnDev !== !!tr?.onDevSell) errs.push(`creator trigger ${!!tr?.onDevSell} != ${!!e.triggerOnDev}`);
  if (!!e.triggerOnHolders !== !!tr?.onHolderAlarm) errs.push(`holder trigger ${!!tr?.onHolderAlarm} != ${!!e.triggerOnHolders}`);
  if (e.watchHours !== undefined && !near(tr?.watchHours, e.watchHours)) errs.push(`watchHours ${tr?.watchHours} != ${e.watchHours}`);
  return errs;
}

export async function runIntentEval(parse: (text: string, ctx: IntentContext) => Promise<IntentResult> | IntentResult) {
  const results = [];
  for (const c of intentCases) {
    const r = await parse(c.text, contextFor(c));
    results.push({ text: c.text, errors: scoreIntent(c, r), by: r.by });
  }
  return { passed: results.filter((r) => r.errors.length === 0).length, total: results.length, results };
}
