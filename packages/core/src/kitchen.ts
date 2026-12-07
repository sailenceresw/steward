import type { StewardEvent, EventType } from "./events";
import { formatValue } from "./format";
import type { ExitPlan } from "./planner";
import { roundToHour } from "./schedule";
import { describeTrigger } from "./trigger";
import type { Mandate } from "./types";

/**
 * The exit kitchen: a run's event log read as a restaurant order. Each step comes from one real
 * event and every figure on it is read from that event's payload, formatted like the pages.
 */
export type KitchenStation = "counter" | "pass" | "chef" | "guards" | "grill" | "quality" | "bag";

export const KITCHEN_STATIONS: Array<{ id: KitchenStation; name: string; does: string }> = [
  { id: "counter", name: "Counter", does: "The trader types a rule and a ticket prints." },
  { id: "pass", name: "Pass", does: "The intent agent turns the rule into a mandate: token, deadline, impact cap and trigger." },
  { id: "chef", name: "Head chef", does: "The planner splits the bag into portions placed in the pool's busy hours." },
  { id: "guards", name: "Eight stations", does: "Every portion passes eight checks. Red stops it and says why." },
  { id: "grill", name: "Grill", does: "The portion fills on Jupiter, paper or live." },
  { id: "quality", name: "Quality check", does: "The fill is scored in basis points against the same-minute pool price." },
  { id: "bag", name: "Handover", does: "The receipt slides out, with the transaction link on live runs." },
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

/** One lamp at a station: lit green, lit red, amber when the check could not run, or dark when the chain stopped before it. */
export type GuardLamp = { guard: string; label: string; state: "pass" | "fail" | "unavailable" | "idle"; detail: string };

export type KitchenStep = {
  /** Position of the source event in the run's log, which is also its place in the Desk log. */
  position: number;
  eventId: string;
  eventType: EventType;
  at: string;
  station: KitchenStation;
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

/** Reads a run's events, in log order, into kitchen steps. Events the kitchen does not show are skipped. */
export function kitchenSteps(events: StewardEvent[]): KitchenStep[] {
  const steps: KitchenStep[] = [];
  let symbol = "token";
  let mandate: Mandate | null = null;
  const sorted = [...events].sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  // The symbol arrives with the plan; read it first so the ticket can name the token.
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
        steps.push({ ...base, at: e.created_at, station: "counter", title: "Order at the counter", lines: [p.ruleText ? `"${p.ruleText}"` : "Rule set in the plan form", `Wallet ${short(p.wallet ?? "")}`], tone: "neutral" });
        if (mandate) steps.push({ ...base, at: e.created_at, station: "pass", title: "Ticket on the pass", lines: ticketLines(mandate, symbol), tone: "neutral" });
        break;
      }
      case "plan_created": {
        const plan = p.plan as ExitPlan;
        const tr = plan?.tranches ?? [];
        const lines = p.triggered ? [`Trigger fired: ${p.triggered.reason}`] : [];
        lines.push(`${tr.length} ${tr.length === 1 ? "portion" : "portions"} before ${hhmm(plan.deadline)}`);
        // A moved schedule shows each portion as an even share, so the replay does not give away the varied sizes.
        const even = p.context?.schedule?.obfuscated && tr.length ? tr.reduce((a, x) => a + x.sizeTokens, 0) / tr.length : null;
        for (const t of tr.slice(0, 6))
          lines.push(even === null ? `#${t.index + 1} around ${hhmm(roundToHour(t.at))}: ${formatValue(t.sizeTokens, "tokens")} ${symbol}, est. impact ${formatValue(t.expectedImpactBps, "bps")}` : `#${t.index + 1} around ${hhmm(roundToHour(t.at))}: about ${formatValue(even, "tokens")} ${symbol}`);
        if (tr.length > 6) lines.push(`and ${tr.length - 6} more`);
        if (plan.shortfallTokens > 0) lines.push(`${formatValue(plan.shortfallTokens, "tokens")} ${symbol} do not fit before the deadline`);
        steps.push({ ...base, at: e.created_at, station: "chef", title: p.triggered ? "Trigger fired: head chef plans again" : "Head chef plans the portions", lines, tone: p.triggered ? "good" : "neutral" });
        break;
      }
      case "tick": {
        if (p.watch) steps.push({ ...base, station: "pass", title: "Ticket waits for its trigger", lines: [p.watch.note ? String(p.watch.note) : "Checked"], tone: "warn" });
        break;
      }
      case "proposal": {
        const action = p.applied?.action ?? p.proposal?.action ?? "continue";
        steps.push({ ...base, station: "chef", title: `Supervisor: ${action.replace("_", " ")}`, lines: [p.proposal?.reason ? String(p.proposal.reason) : "", p.by === "claude" ? "Model check, limits can only tighten" : "Rule-based supervisor"].filter(Boolean), tone: action === "pause" || action === "abort" ? "warn" : "neutral" });
        break;
      }
      case "guard_blocked": {
        const r = p.result ?? {};
        const n = (p.trancheIndex ?? 0) + 1;
        const what = p.skipped ? "skipped" : r.action === "pause" ? "paused the run" : "held back";
        steps.push({ ...base, station: "guards", title: `Portion #${n} ${what} at ${GUARD_LABELS[r.guard] ?? r.guard}`, lines: [String(r.reason ?? "")], lamps: lampsFrom(p.trail), tone: p.skipped ? "bad" : "warn" });
        break;
      }
      case "tranche_sent": {
        const n = (p.trancheIndex ?? 0) + 1;
        const missing = Array.isArray(p.guardTrail) ? p.guardTrail.filter((x: { unavailable?: boolean }) => x.unavailable).length : 0;
        const passTitle = missing ? `Portion #${n} passes, ${missing} ${missing === 1 ? "station" : "stations"} could not check` : `Portion #${n} passes all eight stations`;
        if (p.guardTrail) steps.push({ ...base, station: "guards", title: passTitle, lines: [`${formatValue(p.sizeTokens ?? 0, "tokens")} ${symbol}`], lamps: lampsFrom(p.guardTrail), tone: "good" });
        if (p.status === "awaiting_signature") steps.push({ ...base, station: "grill", title: `Portion #${n} waits for the wallet's signature`, lines: ["Live sale: Phantom signs, Steward never holds the key"], tone: "warn" });
        break;
      }
      case "fill_recorded": {
        const n = (p.trancheIndex ?? 0) + 1;
        const link = p.signature ? `https://explorer.solana.com/tx/${p.signature}` : null;
        steps.push({
          ...base,
          station: "grill",
          title: `Portion #${n} fills on Jupiter`,
          lines: [`${formatValue(p.tokensSold, "tokens")} ${symbol} for ${formatValue(p.usdReceived, "usd")}`, `${formatValue(p.fillPriceUsd, "price")} each · ${p.mode === "live" ? "live" : "paper, at the live quote"}`],
          tone: "good",
          link,
        });
        const b = p.benchmark;
        steps.push({
          ...base,
          station: "quality",
          title: b ? `Quality check: ${b.bps >= 0 ? "+" : ""}${formatValue(b.bps, "bps")} against the pool` : "Quality check: no trades to compare",
          lines: b ? [`Against the volume-weighted price of other trades within ${b.windowSeconds} s: ${formatValue(b.vwapUsd, "price")}`] : ["No other trades in the pool that minute, so this fill has no score"],
          tone: !b ? "neutral" : b.bps >= -50 ? "good" : "warn",
          link,
        });
        break;
      }
      case "run_control": {
        const names: Record<string, string> = { kill: "Kill switch pulled", resume: "Resumed", ack_alarm: "Holder alarm acknowledged", cancel_signature: "Signature cancelled" };
        steps.push({ ...base, station: "counter", title: names[p.action] ?? String(p.action), lines: [p.by ? `By ${p.by}` : "By the run's owner"], tone: p.action === "kill" ? "bad" : "neutral" });
        break;
      }
      case "run_finished": {
        const lastLive = [...sorted].reverse().find((x) => x.type === "fill_recorded" && x.payload?.signature);
        steps.push({
          ...base,
          station: "bag",
          title: "Bagged and handed over",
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
 * A portion held by the same station tick after tick shows once, with a count. The supervisor
 * notes between those holds are folded too when they say the same thing each time.
 */
function foldRepeats(steps: KitchenStep[]): KitchenStep[] {
  const out: KitchenStep[] = [];
  const held = (s: KitchenStep) => s.station === "guards" && s.eventType === "guard_blocked";
  const key = (s: KitchenStep) => `${s.trancheIndex}|${s.title}`;
  const counts = new Map<KitchenStep, number>();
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
