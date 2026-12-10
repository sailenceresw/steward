import type { ExitTrigger, Mandate } from "./types";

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

  // Trigger phrases are cut from `scan` as they are read, so "trailing stop 20%" is not taken for
  // a share to sell and "watch for 7 days" is not taken for the deadline. A rule with no trigger
  // phrase leaves `scan` equal to `t`, so it parses exactly as before.
  const found = readTrigger(t, findHolding(opts.holdings, tokenMint));
  if (found.kind === "question") return found;
  const { trigger, scan } = found;

  const dl = scan.match(
    new RegExp(String.raw`(?:within|in|over|by|across|for|during|next|inside)\s*(?:the\s*)?(?:next\s*)?${NUM}\s*(hours?|hrs?|h|days?|d|weeks?|wks?|w)\b`),
  );
  let deadlineHours: number | null = dl ? toNum(dl[1]!) * unitHours(dl[2]!) : null;
  if (!deadlineHours && /\b(by|before)\s*tomorrow\b|\bwithin a day\b|\bin a day\b/.test(scan)) deadlineHours = 24;
  if (!deadlineHours && /\btoday\b|\btonight\b|\bend of (the\s*)?day\b/.test(scan)) deadlineHours = 12;
  const defaultsUsed: string[] = [];
  // An armed exit with no stated deadline gets one day to sell once it fires, as on the website.
  if (!deadlineHours && trigger) {
    deadlineHours = TRIGGERED_DEADLINE_HOURS;
    defaultsUsed.push("sell within a day once it fires");
  }
  if (!deadlineHours) return { kind: "question", question: "By when do you want to be out? For example: within two hours." };

  let rest = scan;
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

  if (sellFraction === null) {
    sellFraction = 1;
    defaultsUsed.push("sell the whole position");
  }
  if (maxImpactBps === null) defaultsUsed.push("2% impact cap");
  if (maxParticipationPct === null) defaultsUsed.push("10% of hourly volume");
  if (trigger && !found.watchStated) defaultsUsed.push("watch the trigger for 14 days");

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
      ...(trigger ? { trigger } : {}),
    },
  };
}

/** Asked when a take-profit is a multiple and the token's price is not known yet. */
export const TAKE_PROFIT_QUESTION = "At what price in dollars should it take profit?";
/** An armed exit with no deadline gets this long to sell once the trigger fires. */
export const TRIGGERED_DEADLINE_HOURS = 24;
const WATCH_DEFAULT_HOURS = 14 * 24;
const WATCH_MAX_HOURS = 30 * 24;

function findHolding(holdings: HoldingRef[], mint: string): HoldingRef | undefined {
  return holdings.find((h) => h.mint === mint && typeof h.priceUsd === "number" && h.priceUsd > 0) ?? holdings.find((h) => h.mint === mint);
}

/**
 * Reads the start condition of an armed exit, with the same phrases as the website's parser:
 * stop-loss level, take-profit level or multiple, trailing stop, and the creator selling.
 * A multiple becomes a level from the holding's price; with no price it asks for the level.
 */
function readTrigger(
  t: string,
  holding: HoldingRef | undefined,
): { kind: "trigger"; trigger: ExitTrigger | null; scan: string; watchStated: boolean } | { kind: "question"; question: string } {
  let scan = t;
  const cut = (m: RegExpMatchArray) => {
    scan = scan.replace(m[0], " ");
  };

  // Trailing stop first, so its percentage is not read as a share to sell.
  const trail =
    scan.match(/trailing\s*(?:stop(?:[- ]?loss)?)?\s*(?:of|at|@|is)?\s*(\d+(?:\.\d+)?)\s*(?:%|percent)/) ??
    scan.match(/(\d+(?:\.\d+)?)\s*(?:%|percent)\s*trailing(?:\s*stop(?:[- ]?loss)?)?/) ??
    scan.match(/(?:drops?|falls?|dips?|pulls? back|retraces?|comes? (?:back|down)|slides?)\s*(\d+(?:\.\d+)?)\s*(?:%|percent)\s*(?:from|off|below|under)\s*(?:the\s*|its\s*)?(?:high|top|peak|ath)/);
  let trailingPct: number | null = null;
  if (trail) {
    const v = Number(trail[1]);
    if (v > 0 && v < 100) trailingPct = v;
    cut(trail);
  }

  // Take profit, before the stop-loss, so "rises above $2" is not read as a stop.
  const tpWhen = String.raw`\b(?:if|when|once|as soon as)\s+(?:the\s+)?(?:price\s+|it\s+|[a-z0-9$]+\s+)?(?:ever\s+)?`;
  const tpHead = String.raw`take[- ]?profits?\s*(?:on\s+\S+\s+)?`;
  const tpMultiple =
    scan.match(new RegExp(String.raw`${tpHead}(?:at|of|@|is)?\s*(\d+(?:\.\d+)?)\s*x\b`)) ??
    scan.match(new RegExp(String.raw`${tpWhen}(?:does\s+(?:a\s+)?|hits\s+|reaches\s+|goes\s+)?(\d+(?:\.\d+)?)\s*x\b`)) ??
    scan.match(/\b(?:at|on a)\s+(\d+(?:\.\d+)?)\s*x\b/);
  const tpLevel =
    scan.match(new RegExp(String.raw`${tpHead}(?:at|of|@|is|above|over)?\s*\$?\s*(\d+(?:\.\d+)?)(?![\d.]|\s*(?:x\b|%|percent))`)) ??
    scan.match(new RegExp(String.raw`${tpWhen}(?:rises?|climbs?|pumps?|runs?|moons?|jumps?|goes|trades|breaks|gets)\s*(?:up\s*)?(?:above|over|past)\s*\$?\s*(\d+(?:\.\d+)?)`)) ??
    scan.match(new RegExp(String.raw`${tpWhen}(?:hits|reaches|touches|tags)\s*\$\s*(\d+(?:\.\d+)?)`)) ??
    scan.match(/\b(?:or|and)\s+(?:if\s+)?(?:it\s+)?(?:rises?|climbs?|pumps?|runs?|jumps?|goes|trades|breaks|gets)\s*(?:up\s*)?(?:above|over|past)\s*\$?\s*(\d+(?:\.\d+)?)/) ??
    scan.match(/\b(?:or|and)\s+(?:if\s+)?(?:it\s+)?(?:hits|reaches|touches|tags)\s*\$\s*(\d+(?:\.\d+)?)/);
  let multiple: number | null = null;
  let takeProfitUsd: number | null = null;
  if (tpMultiple) {
    multiple = Number(tpMultiple[1]);
    cut(tpMultiple);
  } else if (tpLevel) {
    takeProfitUsd = Number(tpLevel[1]);
    cut(tpLevel);
  } else {
    const doubles = scan.match(new RegExp(String.raw`${tpWhen}(?:doubles|2xs)\b`));
    const triples = scan.match(new RegExp(String.raw`${tpWhen}(?:triples|3xs)\b`));
    if (doubles) {
      multiple = 2;
      cut(doubles);
    } else if (triples) {
      multiple = 3;
      cut(triples);
    }
  }
  if (multiple !== null && multiple > 1) {
    const price = holding?.priceUsd;
    if (!price || !(price > 0)) return { kind: "question", question: TAKE_PROFIT_QUESTION };
    takeProfitUsd = Number((price * multiple).toPrecision(6));
  }

  // Stop-loss: wait, and start selling only when the price falls under a level.
  const stop =
    scan.match(/stop[- ]?loss\s*(?:at|of|@|is)?\s*\$?\s*(\d+(?:\.\d+)?)/) ??
    scan.match(/\b(?:if|when|once|as soon as)\s+(?:the\s+)?(?:price\s+|it\s+|[a-z0-9$]+\s+)?(?:ever\s+)?(?:drops?|falls?|dips?|goes|trades|breaks|gets|crashes|slides)\s*(?:down\s*)?(?:below|under|beneath|to)\s*\$?\s*(\d+(?:\.\d+)?)/) ??
    scan.match(/\b(?:or|and)\s+(?:if\s+)?(?:it\s+)?(?:drops?|falls?|dips?|goes|trades|breaks|crashes|slides)\s*(?:down\s*)?(?:below|under|beneath)\s*\$?\s*(\d+(?:\.\d+)?)/);
  let priceBelowUsd: number | null = null;
  if (stop) {
    priceBelowUsd = Number(stop[1]) || null;
    cut(stop);
  }

  // The creator wallet is its own trigger: it may not be a top-ten holder.
  const dev = scan.match(/\b(?:if|when|once|as soon as)\s+(?:the\s+)?(?:devs?|developers?|creators?|deployers?|dev wallet)\s+(?:wallet\s+)?(?:start\s+(?:to\s+)?)?(?:sells?|dumps?|exits?|unloads?|rugs?)\b/);
  if (dev) cut(dev);

  const watch = scan.match(new RegExp(String.raw`(?:watch|wait|keep watching|arm(?:ed)?)\s*(?:it\s*)?(?:for|up to)\s*${NUM}\s*(hours?|hrs?|h|days?|d|weeks?|wks?|w)\b`));
  if (watch) cut(watch);

  const armed = !!(trailingPct || takeProfitUsd || priceBelowUsd || dev);
  if (!armed) return { kind: "trigger", trigger: null, scan: t, watchStated: false };
  const watchHours = watch ? Math.min(WATCH_MAX_HOURS, toNum(watch[1]!) * unitHours(watch[2]!)) : WATCH_DEFAULT_HOURS;
  return {
    kind: "trigger",
    scan,
    watchStated: !!watch,
    trigger: {
      ...(priceBelowUsd ? { priceBelowUsd } : {}),
      ...(takeProfitUsd ? { priceAboveUsd: takeProfitUsd } : {}),
      ...(trailingPct ? { trailingPct } : {}),
      ...(dev ? { onDevSell: true } : {}),
      watchHours,
    },
  };
}
