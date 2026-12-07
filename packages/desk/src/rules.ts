import type { Mandate } from "./types";

export type HoldingRef = { symbol: string; mint: string; priceUsd?: number | null };

export type RuleResult =
  | { kind: "mandate"; mandate: Mandate; defaultsUsed: string[] }
  | { kind: "question"; question: string };

const WORDS: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  twelve: 12,
  fourteen: 14,
  couple: 2,
  few: 3,
};

const NUM = String.raw`(\d+(?:\.\d+)?|a couple|a few|an|a|one|two|three|four|five|six|seven|eight|nine|ten|twelve|fourteen)`;

function toNum(s: string): number {
  return WORDS[s.trim()] ?? Number(s);
}

function unitHours(u: string): number {
  if (/^(w|wk|wks|week|weeks)$/.test(u)) return 168;
  if (/^(d|day|days)$/.test(u)) return 24;
  return 1;
}

function findMint(text: string, holdings: HoldingRef[], selectedMint?: string | null): string | null {
  const mint = text.match(/[1-9A-HJ-NP-Za-km-z]{32,44}/);
  if (mint) return mint[0]!;
  const sorted = [...holdings].sort((a, b) => b.symbol.length - a.symbol.length);
  for (const h of sorted) {
    if (!h.symbol || h.symbol === "?") continue;
    const sym = h.symbol.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`(^|[^A-Za-z0-9])\\$?${sym}([^A-Za-z0-9]|$)`, "i").test(text)) return h.mint;
  }
  return selectedMint ?? null;
}

/**
 * Turns a plain-English exit rule into a mandate. Missing impact and volume
 * caps fall back to 2% and 10%. A missing deadline asks one question.
 */
export function parseRule(
  raw: string,
  opts: { holdings: HoldingRef[]; selectedMint?: string | null; mode: "judge" | "live" },
): RuleResult {
  const t = ` ${raw.toLowerCase().replace(/[’']/g, "").replace(/\s+/g, " ")} `;
  const tokenMint = findMint(raw, opts.holdings, opts.selectedMint);
  if (!tokenMint) return { kind: "question", question: "Which token should this exit? Open one, or name its ticker." };

  let maxImpactBps: number | null = null;
  const impact =
    t.match(/(\d+(?:\.\d+)?)\s*(%|percent|pct|bps|basis points?)\s*(?:max(?:imum)?\s*)?(?:to|of|in|on|for)?\s*(?:price\s*)?(?:impact|slippage)/) ??
    t.match(/(?:impact|slippage)\s*(?:of|at|under|below|to|limit|cap|max|maximum)?\s*(?:of|at|under|below|to)?\s*(\d+(?:\.\d+)?)\s*(%|percent|pct|bps|basis points?)/) ??
    t.match(/(?:lose|losing|give up)\s*(?:more than|over|above)?\s*(\d+(?:\.\d+)?)\s*(%|percent|pct|bps|basis points?)/);
  if (impact) {
    const v = Number(impact[1]);
    maxImpactBps = /bps|basis/.test(impact[2]!) ? v : v * 100;
  }

  const part =
    t.match(/(\d+(?:\.\d+)?)\s*(?:%|percent)\s*of\s*(?:the\s*)?(?:hourly\s*|pool\s*|daily\s*|trading\s*)?volume/) ??
    t.match(/participation\s*(?:of|at|under|below|cap|max|limit)?\s*(?:of|at)?\s*(\d+(?:\.\d+)?)\s*(?:%|percent)/);
  const maxParticipationPct = part ? Number(part[1]) : null;

  const floor =
    t.match(/(?:not|never|dont|do not)\s*(?:sell\s*)?(?:anything\s*)?(?:below|under)\s*\$?\s*(\d+(?:\.\d+)?)/) ??
    t.match(/(?:floor|minimum price|min price)\s*(?:of|at|is)?\s*\$?\s*(\d+(?:\.\d+)?)/);
  const minPriceUsd = floor ? Number(floor[1]) : null;

  const dl = t.match(
    new RegExp(String.raw`(?:within|in|over|by|across|for|during|next|inside)\s*(?:the\s*)?(?:next\s*)?${NUM}\s*(hours?|hrs?|h|days?|d|weeks?|wks?|w)\b`),
  );
  let deadlineHours: number | null = dl ? toNum(dl[1]!) * unitHours(dl[2]!) : null;
  if (!deadlineHours && /\b(by|before)\s*tomorrow\b|\bwithin a day\b|\bin a day\b/.test(t)) deadlineHours = 24;
  if (!deadlineHours && /\btoday\b|\btonight\b|\bend of (the\s*)?day\b/.test(t)) deadlineHours = 12;
  if (!deadlineHours) return { kind: "question", question: "By when do you want to be out? For example: within two hours." };

  let rest = t;
  if (impact) rest = rest.replace(impact[0], " ");
  if (part) rest = rest.replace(part[0], " ");
  let sellFraction: number | null = null;
  if (/\bhalf\b/.test(rest)) sellFraction = 0.5;
  else if (/\bquarter\b/.test(rest)) sellFraction = 0.25;
  else if (/\bthird\b/.test(rest)) sellFraction = 1 / 3;
  else if (/\b(all|everything|entire|whole|fully|exit|unwind|get out)\b/.test(rest)) sellFraction = 1;
  else {
    const pctSell = rest.match(/(\d+(?:\.\d+)?)\s*(?:%|percent)/);
    if (pctSell) sellFraction = Number(pctSell[1]) / 100;
  }

  const defaultsUsed: string[] = [];
  if (sellFraction === null) {
    sellFraction = 1;
    defaultsUsed.push("sell the whole position");
  }
  if (maxImpactBps === null) defaultsUsed.push("2% impact cap");
  if (maxParticipationPct === null) defaultsUsed.push("10% of hourly volume");

  let mode = opts.mode;
  if (/\blive\b|\bmainnet\b|\breal swap\b/.test(t)) mode = "live";
  if (/\bpaper\b|\bjudge\b|\bdevnet\b/.test(t)) mode = "judge";

  return {
    kind: "mandate",
    defaultsUsed,
    mandate: {
      tokenMint,
      sellFraction: Math.min(1, Math.max(0.01, sellFraction)),
      deadlineHours,
      maxImpactBps: maxImpactBps ?? 200,
      maxParticipationPct: maxParticipationPct ?? 10,
      mode,
      ...(minPriceUsd ? { minPriceUsd } : {}),
    },
  };
}
