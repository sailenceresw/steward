import type { Mandate } from "@steward/core";

/** A token in the wallet. The price lets a take-profit written as a multiple ("2x") become a level. */
export type HoldingRef = { symbol: string; mint: string; priceUsd?: number | null };
export type IntentContext = { holdings: HoldingRef[]; selectedMint?: string | null };

export type IntentFields = {
  tokenMint: string | null;
  sellFraction: number | null;
  deadlineHours: number | null;
  maxImpactBps: number | null;
  maxParticipationPct: number | null;
  minPriceUsd: number | null;
  mode: "paper" | "live" | null;
  /** Start selling only once the price falls under this. */
  triggerPriceUsd?: number | null;
  /** Start selling only once the top holders start selling. */
  triggerOnHolders?: boolean | null;
  /** How long to wait for a trigger, in hours. */
  watchHours?: number | null;
  /** Take profit: start selling once the price rises above this. */
  takeProfitUsd?: number | null;
  /** Take profit written as a multiple of the current price, such as 2 for "2x" or "doubles". */
  takeProfitMultiple?: number | null;
  /** Trailing stop: start selling once the price falls this many percent from its high. */
  trailingPct?: number | null;
  /** Start selling once the token's creator wallet sells. */
  triggerOnDev?: boolean | null;
};

export type IntentResult =
  | { kind: "mandate"; mandate: Mandate; defaultsUsed: string[]; by: "claude" | "rules" }
  | { kind: "question"; question: string; partial: IntentFields; by: "claude" | "rules" };

export const DEFAULTS = { maxImpactBps: 200, maxParticipationPct: 10, sellFraction: 1, watchHours: 14 * 24, triggeredDeadlineHours: 24 } as const;

const WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, fourteen: 14, fifteen: 15, twenty: 20, thirty: 30, "forty-eight": 48, couple: 2, few: 3,
};
const NUM = String.raw`(\d+(?:\.\d+)?|a couple of|a couple|a few|an|a|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fourteen|fifteen|twenty|thirty|forty-eight)`;

function toNum(s: string): number {
  const k = s.replace(/^a (couple|few)( of)?$/, "$1").trim();
  return WORDS[k] ?? Number(k);
}

function unitHours(u: string): number {
  if (/^(w|wk|wks|week|weeks)$/.test(u)) return 168;
  if (/^(d|day|days)$/.test(u)) return 24;
  return 1;
}

/** Resolves the token the rule talks about, from symbols or a mint written in the text. */
export function findToken(text: string, ctx: IntentContext): string | null {
  const mint = text.match(/[1-9A-HJ-NP-Za-km-z]{32,44}/);
  if (mint && ctx.holdings.some((h) => h.mint === mint[0])) return mint[0];
  if (mint) return mint[0];
  const sorted = [...ctx.holdings].sort((a, b) => b.symbol.length - a.symbol.length);
  for (const h of sorted) {
    const sym = h.symbol.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`(^|[^A-Za-z0-9])\\$?${sym}([^A-Za-z0-9]|$)`, "i").test(text)) return h.mint;
  }
  return ctx.selectedMint ?? null;
}

/**
 * Deterministic rule parser. It is the fallback when no model is configured and the
 * baseline the intent agent is scored against.
 */
export function parseRuleFields(raw: string, ctx: IntentContext): IntentFields {
  let t = ` ${raw.toLowerCase().replace(/[’']/g, "").replace(/\s+/g, " ")} `;
  const f: IntentFields = {
    tokenMint: findToken(raw, ctx),
    sellFraction: null,
    deadlineHours: null,
    maxImpactBps: null,
    maxParticipationPct: null,
    minPriceUsd: null,
    mode: null,
    triggerPriceUsd: null,
    triggerOnHolders: null,
    watchHours: null,
    takeProfitUsd: null,
    takeProfitMultiple: null,
    trailingPct: null,
    triggerOnDev: null,
  };
  const cut = (m: RegExpMatchArray) => {
    t = t.replace(m[0], " ");
  };

  // Impact or slippage limit.
  const impactPatterns: RegExp[] = [
    /(\d+(?:\.\d+)?)\s*(%|percent|pct|bps|basis points?)\s*(?:max(?:imum)?\s*)?(?:to|of|in|on|for)?\s*(?:price\s*)?(?:impact|slippage)/,
    /(?:impact|slippage)\s*(?:of|at|under|below|to|limit|cap|max|maximum|<|<=|is|capped at)?\s*(?:of|at|under|below|to)?\s*(\d+(?:\.\d+)?)\s*(%|percent|pct|bps|basis points?)/,
    /(?:lose|losing|give up|bleed|leak)\s*(?:more than|over|above)?\s*(\d+(?:\.\d+)?)\s*(%|percent|pct|bps|basis points?)/,
  ];
  for (const re of impactPatterns) {
    const m = t.match(re);
    if (m) {
      const v = Number(m[1]);
      f.maxImpactBps = /bps|basis/.test(m[2]) ? v : v * 100;
      cut(m);
      break;
    }
  }

  // Share of volume.
  const part =
    t.match(/(\d+(?:\.\d+)?)\s*(?:%|percent)\s*of\s*(?:the\s*)?(?:hourly\s*|pool\s*|daily\s*|trading\s*)?volume/) ??
    t.match(/participation\s*(?:of|at|under|below|cap|max|limit)?\s*(?:of|at)?\s*(\d+(?:\.\d+)?)\s*(?:%|percent)/);
  if (part) {
    f.maxParticipationPct = Number(part[1]);
    cut(part);
  }

  // Trailing stop: before the share to sell is read, so its percentage is not taken for one.
  const trail =
    t.match(/trailing\s*(?:stop(?:[- ]?loss)?)?\s*(?:of|at|@|is)?\s*(\d+(?:\.\d+)?)\s*(?:%|percent)/) ??
    t.match(/(\d+(?:\.\d+)?)\s*(?:%|percent)\s*trailing/) ??
    t.match(/(?:drops?|falls?|dips?|pulls? back|retraces?|comes? (?:back|down)|slides?)\s*(\d+(?:\.\d+)?)\s*(?:%|percent)\s*(?:from|off|below|under)\s*(?:the\s*|its\s*)?(?:high|top|peak|ath)/);
  if (trail) {
    f.trailingPct = Number(trail[1]);
    cut(trail);
  }

  // Take profit: before the price floor, so "rises above $2" is not read as a floor.
  const tpWhen = String.raw`\b(?:if|when|once|as soon as)\s+(?:the\s+)?(?:price\s+|it\s+|[a-z0-9$]+\s+)?(?:ever\s+)?`;
  const tpHead = String.raw`take[- ]?profits?\s*(?:on\s+\S+\s+)?`;
  const tpMultiple =
    t.match(new RegExp(String.raw`${tpHead}(?:at|of|@|is)?\s*(\d+(?:\.\d+)?)\s*x\b`)) ??
    t.match(new RegExp(String.raw`${tpWhen}(?:does\s+(?:a\s+)?|hits\s+|reaches\s+|goes\s+)?(\d+(?:\.\d+)?)\s*x\b`)) ??
    t.match(/\b(?:at|on a)\s+(\d+(?:\.\d+)?)\s*x\b/);
  const tpLevel =
    t.match(new RegExp(String.raw`${tpHead}(?:at|of|@|is|above|over)?\s*\$?\s*(\d+(?:\.\d+)?)(?![\d.]|\s*(?:x\b|%|percent))`)) ??
    t.match(new RegExp(String.raw`${tpWhen}(?:rises?|climbs?|pumps?|runs?|moons?|jumps?|goes|trades|breaks|gets)\s*(?:up\s*)?(?:above|over|past)\s*\$?\s*(\d+(?:\.\d+)?)`)) ??
    t.match(new RegExp(String.raw`${tpWhen}(?:hits|reaches|touches|tags)\s*\$\s*(\d+(?:\.\d+)?)`)) ??
    // The second half of "if it drops below $1 or rises above $2".
    t.match(/\b(?:or|and)\s+(?:if\s+)?(?:it\s+)?(?:rises?|climbs?|pumps?|runs?|jumps?|goes|trades|breaks|gets)\s*(?:up\s*)?(?:above|over|past)\s*\$?\s*(\d+(?:\.\d+)?)/) ??
    t.match(/\b(?:or|and)\s+(?:if\s+)?(?:it\s+)?(?:hits|reaches|touches|tags)\s*\$\s*(\d+(?:\.\d+)?)/);
  if (tpMultiple) {
    f.takeProfitMultiple = Number(tpMultiple[1]);
    cut(tpMultiple);
  } else if (tpLevel) {
    f.takeProfitUsd = Number(tpLevel[1]);
    cut(tpLevel);
  } else if (new RegExp(String.raw`${tpWhen}(?:doubles|2xs)\b`).test(t)) f.takeProfitMultiple = 2;
  else if (new RegExp(String.raw`${tpWhen}(?:triples|3xs)\b`).test(t)) f.takeProfitMultiple = 3;

  // Stop-loss trigger: wait, and start selling only when the price falls under a level.
  const trig =
    t.match(/stop[- ]?loss\s*(?:at|of|@|is)?\s*\$?\s*(\d+(?:\.\d+)?)/) ??
    t.match(/\b(?:if|when|once|as soon as)\s+(?:the\s+)?(?:price\s+|it\s+|[a-z0-9$]+\s+)?(?:ever\s+)?(?:drops?|falls?|dips?|goes|trades|breaks|gets|crashes|slides)\s*(?:down\s*)?(?:below|under|beneath|to)\s*\$?\s*(\d+(?:\.\d+)?)/) ??
    // The second half of "when it hits $2 or drops below $1".
    t.match(/\b(?:or|and)\s+(?:if\s+)?(?:it\s+)?(?:drops?|falls?|dips?|goes|trades|breaks|crashes|slides)\s*(?:down\s*)?(?:below|under|beneath)\s*\$?\s*(\d+(?:\.\d+)?)/);
  if (trig) {
    f.triggerPriceUsd = Number(trig[1]);
    cut(trig);
  }
  if (/\b(?:if|when|once|as soon as)\s+(?:the\s+)?(?:whales?|top holders?|insiders?|big holders?|team)\s+(?:start\s+(?:to\s+)?)?(?:sells?|dumps?|exits?|leaves?|unloads?)/.test(t)) f.triggerOnHolders = true;
  // The creator wallet is its own trigger: it may not be a top-ten holder.
  if (/\b(?:if|when|once|as soon as)\s+(?:the\s+)?(?:devs?|developers?|creators?|deployers?|dev wallet)\s+(?:wallet\s+)?(?:start\s+(?:to\s+)?)?(?:sells?|dumps?|exits?|unloads?|rugs?)/.test(t)) f.triggerOnDev = true;
  const watch = t.match(new RegExp(String.raw`(?:watch|wait|keep watching|arm(?:ed)?)\s*(?:it\s*)?(?:for|up to)\s*${NUM}\s*(hours?|hrs?|h|days?|d|weeks?|wks?|w)\b`));
  if (watch) {
    f.watchHours = toNum(watch[1]) * unitHours(watch[2]);
    cut(watch);
  }

  // Price floor.
  const floor =
    t.match(/(?:not|never|dont|do not|no sales?)\s*(?:sell\s*)?(?:anything\s*)?(?:below|under|beneath)\s*\$?\s*(\d+(?:\.\d+)?)/) ??
    t.match(/(?:floor|minimum price|min price|min\.? price)\s*(?:of|at|is)?\s*\$?\s*(\d+(?:\.\d+)?)/) ??
    t.match(/only\s*(?:sell\s*)?(?:above|over)\s*\$?\s*(\d+(?:\.\d+)?)/) ??
    t.match(/(?:above|over)\s*\$\s*(\d+(?:\.\d+)?)/);
  if (floor) {
    f.minPriceUsd = Number(floor[1]);
    cut(floor);
  }

  // Deadline.
  const dl = t.match(
    new RegExp(String.raw`(?:within|in|over|by|across|for|during|next|the next|inside)\s*(?:the\s*)?(?:next\s*)?${NUM}\s*(hours?|hrs?|h|days?|d|weeks?|wks?|w)\b`),
  ) ?? t.match(new RegExp(String.raw`\b${NUM}[\s-]*(hours?|hrs?|h|days?|d|weeks?|wks?|w)\b`));
  if (dl) {
    f.deadlineHours = toNum(dl[1]) * unitHours(dl[2]);
    cut(dl);
  } else if (/\b(by|before)\s*tomorrow\b|\bwithin a day\b|\bin a day\b|\bovernight\b/.test(t)) f.deadlineHours = 24;
  else if (/\b(by|before)\s*(the\s*)?end of (the\s*)?week\b|\bthis week\b/.test(t)) f.deadlineHours = 168;
  else if (/\btoday\b|\btonight\b|\bend of (the\s*)?day\b/.test(t)) f.deadlineHours = 12;
  else if (/\bover the weekend\b/.test(t)) f.deadlineHours = 48;

  // How much to sell.
  const pctSell = t.match(/(\d+(?:\.\d+)?)\s*(?:%|percent)(?:\s*of)?(?:\s*(?:my|the|this|it|position|bag|holding|stack|tokens?))?/);
  if (/\btwo[- ]thirds\b/.test(t)) f.sellFraction = 2 / 3;
  else if (/\bthree[- ]quarters\b/.test(t)) f.sellFraction = 0.75;
  else if (/\bhalf\b/.test(t)) f.sellFraction = 0.5;
  else if (/\b(a|one)[- ]third\b/.test(t)) f.sellFraction = 1 / 3;
  else if (/\b(a|one)?[- ]?quarter\b/.test(t)) f.sellFraction = 0.25;
  else if (pctSell) f.sellFraction = Number(pctSell[1]) / 100;
  else if (/\b(all|everything|entire|whole|fully|completely|get out|exit|dump|unwind|close)\b/.test(t)) f.sellFraction = 1;

  if (/\blive\b|\breal money\b|\bmainnet\b/.test(t)) f.mode = "live";
  else if (/\bpaper\b|\bsimulat/.test(t)) f.mode = "paper";
  return f;
}

/** Fills defaults, asks one question when a required field is missing. */
export function finishIntent(f: IntentFields, by: "claude" | "rules", ctx?: IntentContext): IntentResult {
  if (!f.tokenMint) return { kind: "question", question: "Which token do you want to exit?", partial: f, by };
  // A multiple becomes a level here, in code, from the price in the report.
  let takeProfitUsd = f.takeProfitUsd && f.takeProfitUsd > 0 ? f.takeProfitUsd : null;
  if (!takeProfitUsd && f.takeProfitMultiple && f.takeProfitMultiple > 1) {
    const price = ctx?.holdings.find((h) => h.mint === f.tokenMint)?.priceUsd;
    if (!price || !(price > 0)) return { kind: "question", question: "At what price in dollars should it take profit?", partial: f, by };
    takeProfitUsd = Number((price * f.takeProfitMultiple).toPrecision(6));
  }
  const trailingPct = f.trailingPct && f.trailingPct > 0 ? f.trailingPct : null;
  const armed = !!f.triggerPriceUsd || !!f.triggerOnHolders || !!f.triggerOnDev || !!takeProfitUsd || !!trailingPct;
  const defaultsUsed0: string[] = [];
  // An armed exit with no stated deadline gets one day to sell once the trigger fires.
  const deadlineHours = f.deadlineHours && f.deadlineHours > 0 ? f.deadlineHours : armed ? DEFAULTS.triggeredDeadlineHours : null;
  if (!deadlineHours) return { kind: "question", question: "By when do you want to be out? For example: within three days.", partial: f, by };
  if (!f.deadlineHours) defaultsUsed0.push("sell within a day once it fires");
  const defaultsUsed: string[] = [...defaultsUsed0];
  if (f.maxImpactBps === null) defaultsUsed.push("impact limit");
  if (f.maxParticipationPct === null) defaultsUsed.push("share of volume");
  if (f.sellFraction === null) defaultsUsed.push("sell the whole position");
  if (armed && !f.watchHours) defaultsUsed.push("watch the trigger for 14 days");
  const mandate: Mandate = {
    tokenMint: f.tokenMint,
    sellFraction: Math.min(1, Math.max(0, f.sellFraction ?? DEFAULTS.sellFraction)),
    deadlineHours,
    maxImpactBps: f.maxImpactBps ?? DEFAULTS.maxImpactBps,
    maxParticipationPct: f.maxParticipationPct ?? DEFAULTS.maxParticipationPct,
    mode: f.mode ?? "paper",
    ...(f.minPriceUsd ? { minPriceUsd: f.minPriceUsd } : {}),
    ...(armed
      ? {
          trigger: {
            ...(f.triggerPriceUsd ? { priceBelowUsd: f.triggerPriceUsd } : {}),
            ...(takeProfitUsd ? { priceAboveUsd: takeProfitUsd } : {}),
            ...(trailingPct ? { trailingPct } : {}),
            ...(f.triggerOnDev ? { onDevSell: true } : {}),
            ...(f.triggerOnHolders ? { onHolderAlarm: true } : {}),
            watchHours: Math.min(24 * 30, f.watchHours ?? DEFAULTS.watchHours),
          },
        }
      : {}),
  };
  return { kind: "mandate", mandate, defaultsUsed, by };
}

export function parseRule(text: string, ctx: IntentContext): IntentResult {
  return finishIntent(parseRuleFields(text, ctx), "rules", ctx);
}
