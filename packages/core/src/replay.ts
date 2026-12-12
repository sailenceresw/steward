import type { StewardEvent, EventType } from "./events";
import { formatValue } from "./format";
import type { ExitPlan } from "./planner";
import { roundToHour } from "./schedule";
import { describeTrigger } from "./trigger";
import type { Mandate } from "./types";

/**
 * The trade replay: a run's event log read as the stages of an exit. Each step comes from one real
 * event and every figure on it is read from that event's payload, formatted like the pages.
 */
export type ReplayStage = "rule" | "mandate" | "plan" | "checks" | "fill" | "score" | "receipt";

export const REPLAY_STAGES: Array<{ id: ReplayStage; name: string; does: string }> = [
  { id: "rule", name: "Rule", does: "You write the exit in plain words." },
  { id: "mandate", name: "Mandate", does: "The rule becomes hard limits: token, deadline, impact cap and trigger." },
  { id: "plan", name: "Plan", does: "The position is split into sales placed in the pool's busy hours." },
  { id: "checks", name: "8 checks", does: "Every sale passes eight checks. One red stops it and says why." },
  { id: "fill", name: "Fill", does: "The sale fills on Jupiter, paper or live." },
  { id: "score", name: "Score", does: "The fill is scored in basis points against the same-minute pool price." },
  { id: "receipt", name: "Receipt", does: "Tokens sold, dollars received, and the transaction link on live runs." },
];

/** The eight guards in the order the guard chain runs them. */
export const GUARD_ORDER = ["killSwitch", "deadline", "priceGap", "minPrice", "impactCap", "participationCap", "lpPull", "holderAlarm"] as const;

export const GUARD_LABELS: Record<string, string> = {
  killSwitch: "Kill switch",
  deadline: "Deadline",
  priceGap: "Price check",
  minPrice: "Price floor",
  impactCap: "Impact limit",
  participationCap: "Volume share",
  lpPull: "LP pull alarm",
  holderAlarm: "Holder alarm",
  minSize: "Under $1",
  jupiterOrder: "Jupiter order",
  slippageCeiling: "Slippage ceiling",
  launchCooldown: "Launch cooldown",
  allowance: "Allowance check",
};

/** One lamp per check: lit green, lit red, amber when the check could not run, or dark when the chain stopped before it. */
export type GuardLamp = { guard: string; label: string; state: "pass" | "fail" | "unavailable" | "idle"; detail: string };

export type ReplayStep = {
  /** Position of the source event in the run's log, which is also its place in the Desk log. */
  position: number;
  eventId: string;
  eventType: EventType;
  at: string;
  stage: ReplayStage;
  title: string;
  lines: string[];
  trancheIndex: number | null;
  lamps: GuardLamp[] | null;
  tone: "neutral" | "good" | "warn" | "bad";
  /** Explorer link for a live fill. */
  link: string | null;
};

const short = (a: string) => (a.length > 12 ? `${a.slice(0, 4)}…${a.slice(-4)}` : a);
const hhmm = (iso: string) => `${iso.slice(5, 10)} ${iso.slice(11, 16)} UTC`;

function lampsFrom(trail: Array<{ guard: string; pass: boolean; detail: string; unavailable?: boolean }> | undefined): GuardLamp[] {
  const seen = new Map((trail ?? []).map((t) => [t.guard, t]));
  const lamps: GuardLamp[] = GUARD_ORDER.map((g) => {
    const t = seen.get(g);
    return { guard: g, label: GUARD_LABELS[g], state: t ? (t.unavailable ? "unavailable" : t.pass ? "pass" : "fail") : "idle", detail: t?.detail ?? "not reached" };
  });
  // Blocks outside the eight checks (under $1, a failed Jupiter order) show as a ninth lamp.
  for (const t of trail ?? []) if (!(GUARD_ORDER as readonly string[]).includes(t.guard)) lamps.push({ guard: t.guard, label: GUARD_LABELS[t.guard] ?? t.guard, state: t.pass ? "pass" : "fail", detail: t.detail });
  return lamps;
}

/** Where the rest of a sale went when only the part that fits was signed. */
function restLine(rest: { sizeTokens: number; at: string | null; index: number | null } | undefined, symbol: string): string[] {
  if (!rest) return [];
  const size = `The other ${formatValue(rest.sizeTokens, "tokens")} ${symbol}`;
  return [rest.at && rest.index !== null ? `${size} became sale #${rest.index + 1}, from ${hhmm(rest.at)}` : `${size} had no hour left before the deadline and stayed in the wallet`];
}

function ticketLines(m: Mandate, symbol: string): string[] {
  const lines = [
    `${symbol}: sell ${formatValue(m.sellFraction * 100, "pct")} within ${m.deadlineHours} h`,
    `Impact cap ${formatValue(m.maxImpactBps / 100, "pct")} · at most ${formatValue(m.maxParticipationPct, "pct")} of hourly volume`,
  ];
  if (m.minPriceUsd) lines.push(`Floor ${formatValue(m.minPriceUsd, "price")}`);
  lines.push(m.trigger ? `Waits ${describeTrigger(m.trigger)}` : "No trigger: starts now");
  lines.push(m.mode === "live" ? "Live: each sale signed in Phantom" : "Paper mode");
  return lines;
}

/** Reads a run's events, in log order, into replay steps. Events the replay does not show are skipped. */
export function replaySteps(events: StewardEvent[]): ReplayStep[] {
  const steps: ReplayStep[] = [];
  let symbol = "token";
  let mandate: Mandate | null = null;
  const sorted = [...events].sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  // The symbol arrives with the plan; read it first so the mandate can name the token.
  for (const e of sorted) if (e.type === "plan_created" && e.payload?.context?.symbol) {
    symbol = e.payload.context.symbol;
    break;
  }
  for (const e of sorted) {
    const p = e.payload ?? {};
    const base = { position: e.position ?? steps.length, eventId: e.id, eventType: e.type, at: (p.at as string) ?? e.created_at, trancheIndex: (p.trancheIndex as number | undefined) ?? null, lamps: null, link: null };
    switch (e.type) {
      case "mandate_confirmed": {
        mandate = p.mandate as Mandate;
        steps.push({ ...base, at: e.created_at, stage: "rule", title: "Rule received", lines: [p.ruleText ? `"${p.ruleText}"` : "Rule set in the plan form", `Wallet ${short(p.wallet ?? "")}`], tone: "neutral" });
        if (mandate) steps.push({ ...base, at: e.created_at, stage: "mandate", title: "Mandate set", lines: ticketLines(mandate, symbol), tone: "neutral" });
        break;
      }
      case "plan_created": {
        const plan = p.plan as ExitPlan;
        const tr = plan?.tranches ?? [];
        const lines = p.triggered ? [`Trigger fired: ${p.triggered.reason}`] : [];
        lines.push(`${tr.length} ${tr.length === 1 ? "sale" : "sales"} before ${hhmm(plan.deadline)}`);
        // A moved schedule shows each sale as an even share, so the replay does not give away the varied sizes.
        const even = p.context?.schedule?.obfuscated && tr.length ? tr.reduce((a, x) => a + x.sizeTokens, 0) / tr.length : null;
        for (const t of tr.slice(0, 6))
          lines.push(even === null ? `#${t.index + 1} around ${hhmm(roundToHour(t.at))}: ${formatValue(t.sizeTokens, "tokens")} ${symbol}, est. impact ${formatValue(t.expectedImpactBps, "bps")}` : `#${t.index + 1} around ${hhmm(roundToHour(t.at))}: about ${formatValue(even, "tokens")} ${symbol}`);
        if (tr.length > 6) lines.push(`and ${tr.length - 6} more`);
        if (plan.shortfallTokens > 0) lines.push(`${formatValue(plan.shortfallTokens, "tokens")} ${symbol} do not fit before the deadline`);
        steps.push({ ...base, at: e.created_at, stage: "plan", title: p.triggered ? "Trigger fired: plan rebuilt" : "Exit planned", lines, tone: p.triggered ? "good" : "neutral" });
        break;
      }
      case "tick": {
        if (p.watch) steps.push({ ...base, stage: "mandate", title: "Waiting for the trigger", lines: [p.watch.note ? String(p.watch.note) : "Checked"], tone: "warn" });
        break;
      }
      case "proposal": {
        const action = p.applied?.action ?? p.proposal?.action ?? "continue";
        steps.push({ ...base, stage: "plan", title: `Supervisor: ${action.replace("_", " ")}`, lines: [p.proposal?.reason ? String(p.proposal.reason) : "", p.by === "claude" ? "Model check, limits can only tighten" : "Rule-based supervisor"].filter(Boolean), tone: action === "pause" || action === "abort" ? "warn" : "neutral" });
        break;
      }
      case "guard_blocked": {
        const r = p.result ?? {};
        const n = (p.trancheIndex ?? 0) + 1;
        const what = p.skipped ? "skipped" : r.action === "pause" ? "paused the run" : "held back";
        steps.push({ ...base, stage: "checks", title: `Sale #${n} ${what} by ${GUARD_LABELS[r.guard] ?? r.guard}`, lines: [String(r.reason ?? "")], lamps: lampsFrom(p.trail), tone: p.skipped ? "bad" : "warn" });
        break;
      }
      case "tranche_sent": {
        const n = (p.trancheIndex ?? 0) + 1;
        const missing = Array.isArray(p.guardTrail) ? p.guardTrail.filter((x: { unavailable?: boolean }) => x.unavailable).length : 0;
        // Runs recorded before a check existed carry fewer entries; say how many ran, not "all eight".
        const ran = Array.isArray(p.guardTrail) ? p.guardTrail.filter((x: { guard: string }) => (GUARD_ORDER as readonly string[]).includes(x.guard)).length : 0;
        const passTitle = missing
          ? `Sale #${n} passes, ${missing} ${missing === 1 ? "check" : "checks"} could not run`
          : ran >= GUARD_ORDER.length
            ? `Sale #${n} passes all eight checks`
            : `Sale #${n} passes all ${ran} checks that ran`;
        if (p.guardTrail) steps.push({ ...base, stage: "checks", title: passTitle, lines: [`${formatValue(p.sizeTokens ?? 0, "tokens")} ${symbol}${p.plannedTokens ? `, the part of ${formatValue(p.plannedTokens, "tokens")} that fits this hour` : ""}`], lamps: lampsFrom(p.guardTrail), tone: "good" });
        if (p.status === "awaiting_signature") steps.push({ ...base, stage: "fill", title: `Sale #${n} waits for the wallet's signature`, lines: ["Live sale: Phantom signs, Steward never holds the key"], tone: "warn" });
        break;
      }
      case "fill_recorded": {
        const n = (p.trancheIndex ?? 0) + 1;
        const link = p.signature ? `https://explorer.solana.com/tx/${p.signature}` : null;
        steps.push({
          ...base,
          stage: "fill",
          title: `Sale #${n} fills on Jupiter`,
          lines: [`${formatValue(p.tokensSold, "tokens")} ${symbol} for ${formatValue(p.usdReceived, "usd")}`, `${formatValue(p.fillPriceUsd, "price")} each · ${p.mode === "live" ? "live" : "paper, at the live quote"}`, ...restLine(p.rest, symbol)],
          tone: "good",
          link,
        });
        const b = p.benchmark;
        steps.push({
          ...base,
          stage: "score",
          title: b ? `Score: ${b.bps >= 0 ? "+" : ""}${formatValue(b.bps, "bps")} against the pool` : "Score: no trades to compare",
          lines: b ? [`Against the volume-weighted price of other trades within ${b.windowSeconds} s: ${formatValue(b.vwapUsd, "price")}`] : ["No other trades in the pool that minute, so this fill has no score"],
          tone: !b ? "neutral" : b.bps >= -50 ? "good" : "warn",
          link,
        });
        break;
      }
      case "run_control": {
        const names: Record<string, string> = { kill: "Kill switch pulled", resume: "Resumed", ack_alarm: "Holder alarm acknowledged", cancel_signature: "Signature cancelled" };
        steps.push({ ...base, stage: "rule", title: names[p.action] ?? String(p.action), lines: [p.by ? `By ${p.by}` : "By the run's owner"], tone: p.action === "kill" ? "bad" : "neutral" });
        break;
      }
      case "run_finished": {
        const lastLive = [...sorted].reverse().find((x) => x.type === "fill_recorded" && x.payload?.signature);
        steps.push({
          ...base,
          stage: "receipt",
          title: "Exit complete",
          lines: [`Sold ${formatValue(p.soldTokens ?? 0, "tokens")} ${symbol} for ${formatValue(p.proceedsUsd ?? 0, "usd")}`, `Finished: ${p.reason}`],
          tone: "good",
          link: lastLive ? `https://explorer.solana.com/tx/${lastLive.payload.signature}` : null,
        });
        break;
      }
    }
  }
  return foldRepeats(steps);
}

/**
 * A sale held by the same check tick after tick shows once, with a count. The supervisor
 * notes between those holds are folded too when they say the same thing each time.
 */
function foldRepeats(steps: ReplayStep[]): ReplayStep[] {
  const out: ReplayStep[] = [];
  const held = (s: ReplayStep) => s.stage === "checks" && s.eventType === "guard_blocked";
  const key = (s: ReplayStep) => `${s.trancheIndex}|${s.title}`;
  const counts = new Map<ReplayStep, number>();
  for (const s of steps) {
    if (held(s)) {
      // Look back past supervisor notes for the same hold.
      let j = out.length - 1;
      while (j >= 0 && out[j].eventType === "proposal") j--;
      const prev = j >= 0 ? out[j] : null;
      if (prev && held(prev) && key(prev) === key(s)) {
        const notes = out.slice(j + 1);
        if (notes.every((n) => n.title === notes[0].title)) {
          out.length = j + 1;
          counts.set(prev, (counts.get(prev) ?? 1) + 1);
          prev.lines = [prev.lines[0], `Checked ${counts.get(prev)} times in a row, held each time; last check ${hhmm(s.at)}`];
          continue;
        }
      }
    }
    out.push(s);
  }
  return out;
}
