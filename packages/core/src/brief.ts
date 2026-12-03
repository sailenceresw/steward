import { formatValue } from "./format";
import type { ExitReport, HoldingReport } from "./report";

/** How one holding moved between two exit reports of the same wallet. */
export type BriefLine = {
  mint: string;
  symbol: string;
  status: "new" | "gone" | "held";
  markedNow: number | null;
  realisableNow: number | null;
  /** Share of marked value lost to impact if sold at once, in percent. */
  haircutPctNow: number | null;
  haircutPctBefore: number | null;
  daysNow: number | null;
  daysBefore: number | null;
  holderAlarmNow: boolean;
  holderAlarmBefore: boolean;
  /** Why this line is worth a reader's attention, worst first. Empty when nothing moved much. */
  reasons: string[];
};

export type WeeklyBrief = {
  wallet: string;
  fromScanId: string | null;
  toScanId: string;
  markedNow: number;
  realisableNow: number;
  markedBefore: number | null;
  realisableBefore: number | null;
  /** Realisable over marked, in percent: how much of the paper value would survive a sale today. */
  keepPctNow: number | null;
  keepPctBefore: number | null;
  lines: BriefLine[];
};

/** Thresholds for "this moved enough to mention". */
export const BRIEF_RULES = {
  /** Haircut grew by at least this many percentage points. */
  haircutPp: 5,
  /** Days to exit grew by at least this factor and by at least half a day. */
  daysFactor: 1.5,
  daysMin: 0.5,
  /** A haircut at or above this is flagged even when it did not move. */
  trappedPct: 25,
} as const;

const pctOf = (bps: number | null | undefined) => (bps === null || bps === undefined ? null : bps / 100);

function keepPct(marked: number, realisable: number): number | null {
  return marked > 0 ? (realisable / marked) * 100 : null;
}

function lineFor(mint: string, now: HoldingReport | undefined, before: HoldingReport | undefined): BriefLine {
  const h = (now ?? before)!;
  const line: BriefLine = {
    mint,
    symbol: h.symbol,
    status: now && before ? "held" : now ? "new" : "gone",
    markedNow: now?.values.marked.value ?? null,
    realisableNow: now?.values.realisable.value ?? null,
    haircutPctNow: pctOf(now?.values.haircut.value),
    haircutPctBefore: pctOf(before?.values.haircut.value),
    daysNow: now?.values.daysToExit.value ?? null,
    daysBefore: before?.values.daysToExit.value ?? null,
    holderAlarmNow: now?.holderAlarm ?? false,
    holderAlarmBefore: before?.holderAlarm ?? false,
    reasons: [],
  };
  if (!now) return line;
  const r = line.reasons;
  if (line.holderAlarmNow && !line.holderAlarmBefore) r.push("top holders started selling");
  if (line.haircutPctNow !== null && line.haircutPctBefore !== null && line.haircutPctNow - line.haircutPctBefore >= BRIEF_RULES.haircutPp)
    r.push(`selling at once now loses ${formatValue(line.haircutPctNow, "pct")}, up from ${formatValue(line.haircutPctBefore, "pct")}`);
  else if (line.haircutPctNow !== null && line.haircutPctNow >= BRIEF_RULES.trappedPct)
    r.push(`selling at once loses ${formatValue(line.haircutPctNow, "pct")}`);
  if (line.daysNow === null && line.daysBefore !== null) r.push("no clean exit at your limits any more");
  else if (
    line.daysNow !== null &&
    line.daysBefore !== null &&
    line.daysNow >= line.daysBefore * BRIEF_RULES.daysFactor &&
    line.daysNow - line.daysBefore >= BRIEF_RULES.daysMin
  )
    r.push(`a clean exit now takes ${formatValue(line.daysNow, "days")}, up from ${formatValue(line.daysBefore, "days")}`);
  if (line.holderAlarmBefore && !line.holderAlarmNow) r.push("holder selling has stopped");
  return line;
}

/**
 * Compares this week's exit report with the previous one for the same wallet. Pure: every
 * number comes from the two reports, so the brief can be tested and replayed.
 */
export function weeklyBrief(before: ExitReport | null, now: ExitReport): WeeklyBrief {
  const prev = new Map((before?.holdings ?? []).map((h) => [h.mint, h]));
  const curr = new Map(now.holdings.map((h) => [h.mint, h]));
  const mints = [...new Set([...curr.keys(), ...prev.keys()])];
  const lines = mints.map((m) => lineFor(m, curr.get(m), prev.get(m)));
  // Lines with reasons first, the biggest positions first within each group.
  lines.sort((a, b) => Number(b.reasons.length > 0) - Number(a.reasons.length > 0) || (b.markedNow ?? 0) - (a.markedNow ?? 0));
  const markedNow = now.totals.marked.value;
  const realisableNow = now.totals.realisable.value;
  return {
    wallet: now.wallet,
    fromScanId: before?.scanId ?? null,
    toScanId: now.scanId,
    markedNow,
    realisableNow,
    markedBefore: before?.totals.marked.value ?? null,
    realisableBefore: before?.totals.realisable.value ?? null,
    keepPctNow: keepPct(markedNow, realisableNow),
    keepPctBefore: before ? keepPct(before.totals.marked.value, before.totals.realisable.value) : null,
    lines,
  };
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Telegram HTML for a brief. `reportUrl` opens this week's report. */
export function briefMessage(b: WeeklyBrief, reportUrl: string, maxLines = 6): string {
  const short = `${b.wallet.slice(0, 4)}…${b.wallet.slice(-4)}`;
  const out = [`<b>Weekly exit brief</b> for ${short}`];
  let total = `On paper ${formatValue(b.markedNow, "usd")}. Selling everything today would bring about ${formatValue(b.realisableNow, "usd")}`;
  if (b.keepPctNow !== null) total += ` (${formatValue(b.keepPctNow, "pct")} of paper value)`;
  out.push(total + ".");
  if (b.keepPctBefore !== null && b.keepPctNow !== null) {
    const d = b.keepPctNow - b.keepPctBefore;
    out.push(Math.abs(d) < 1 ? "About the same share as last week." : `Last week it was ${formatValue(b.keepPctBefore, "pct")}.`);
  }
  const flagged = b.lines.filter((l) => l.reasons.length > 0);
  const gone = b.lines.filter((l) => l.status === "gone");
  const added = b.lines.filter((l) => l.status === "new");
  if (flagged.length === 0) out.push("", "Nothing in this wallet got harder to sell this week.");
  else {
    out.push("", "What changed:");
    for (const l of flagged.slice(0, maxLines)) out.push(`• <b>${esc(l.symbol)}</b>: ${l.reasons.join("; ")}`);
    if (flagged.length > maxLines) out.push(`• and ${flagged.length - maxLines} more in the report`);
  }
  if (added.length) out.push(`New since last week: ${added.map((l) => esc(l.symbol)).join(", ")}.`);
  if (gone.length) out.push(`No longer held: ${gone.map((l) => esc(l.symbol)).join(", ")}.`);
  out.push("", `Full report and exit plans: ${reportUrl}`);
  return out.join("\n");
}
