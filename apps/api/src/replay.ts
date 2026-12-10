// The run's event log, in core's StewardEvent shape, and the replay the phone reads from it.
// The steps come from core's replaySteps, the same reader the website uses. The phone only
// changes the wording that would be wrong for a phone run (see phoneReplay).
import { fillBenchmarkBps, REPLAY_STAGES, replaySteps, type EventType, type FillBenchmark, type PoolTrade, type ReplayStep, type StewardEvent } from "@steward/core";
import type { RunRecord } from "./store";

/** Adds one event at the end of the run's log. The position is its place in the log. */
export function appendEvent(run: RunRecord, type: EventType, payload: Record<string, unknown>, at: string): void {
  const events = (run.events ??= []);
  events.push({ id: crypto.randomUUID(), run_id: run.id, type, payload: { at, ...payload }, created_at: at, position: events.length });
}

/** The plan as core's plan_created event carries it. */
export function planPayload(run: RunRecord, triggered?: { at: string; reason: string; kind?: string }): Record<string, unknown> {
  return {
    plan: {
      tranches: run.tranches.map((t) => ({ index: t.index, at: t.at, sizeTokens: t.sizeTokens, expectedImpactBps: t.expectedImpactBps, expectedOutUsd: t.expectedOutUsd })),
      deadline: run.deadline,
      shortfallTokens: run.shortfallTokens ?? 0,
    },
    context: { symbol: run.row.symbol },
    ...(triggered ? { triggered } : {}),
  };
}

const num = (x: unknown): number => {
  const n = Number(x);
  return Number.isFinite(n) ? n : 0;
};

/** CoinGecko pool trades priced for this token, as the website reads them. */
export function mapPoolTrades(json: any, mint: string): PoolTrade[] {
  return (json?.data ?? []).map((t: any) => {
    const a = t.attributes ?? {};
    const fromIsToken = a.from_token_address === mint;
    return {
      ts: Math.floor(Date.parse(a.block_timestamp) / 1000),
      kind: a.kind === "buy" ? "buy" : "sell",
      tokenPriceUsd: num(fromIsToken ? a.price_from_in_usd : a.price_to_in_usd),
      tokenAmount: num(fromIsToken ? a.from_token_amount : a.to_token_amount),
      volumeUsd: num(a.volume_in_usd),
      trader: String(a.tx_from_address ?? ""),
    };
  });
}

export type Score = { benchmark: (FillBenchmark & { windowSeconds: number }) | null; note: string | null };

/**
 * Scores a fill against other trades in the pool, as the website does: two minutes before the fill,
 * then fifteen. `trades` reads one window and returns null when it could not.
 */
export async function scoreFill(
  fill: { tokensSold: number; usdReceived: number },
  atMs: number,
  taxBps: number,
  trades: (fromMs: number, toMs: number) => Promise<PoolTrade[] | null>,
): Promise<Score> {
  let read = false;
  for (const windowSeconds of [120, 900]) {
    const fromMs = atMs - windowSeconds * 1000;
    const list = await trades(fromMs, atMs).catch(() => null);
    if (!list) continue;
    read = true;
    const inWindow = list.filter((t) => t.ts * 1000 >= fromMs && t.ts * 1000 <= atMs);
    const b = fillBenchmarkBps(fill, inWindow, taxBps);
    if (b) return { benchmark: { ...b, windowSeconds }, note: null };
  }
  return { benchmark: null, note: read ? "No other trades in the pool in the 15 minutes before this fill, so it has no score" : "CoinGecko did not return the pool's trades, so this fill has no score" };
}

/**
 * Core's replay steps for a phone run. A judge run signs a devnet memo and fills on paper, so its
 * links open devnet and its fill is called a paper fill. A live sale is signed in the phone's wallet.
 * A fill without a score says why, from the note saved with it.
 */
export function phoneReplay(run: RunRecord): { stages: typeof REPLAY_STAGES; steps: ReplayStep[] } {
  const events = (run.events ?? []) as StewardEvent[];
  const notes = new Map(events.filter((e) => e.type === "fill_recorded").map((e) => [e.id, e.payload?.scoreNote as string | null | undefined]));
  const judge = run.mode === "judge";
  const steps = replaySteps(events).map((s) => {
    const step = { ...s, lines: [...s.lines] };
    if (step.link && judge) step.link = `${step.link}?cluster=devnet`;
    if (step.stage === "mandate") step.lines = step.lines.map((l) => (l === "Live: each sale signed in Phantom" ? "Live: each sale signed in your wallet" : l));
    if (step.eventType === "fill_recorded" && step.stage === "fill") {
      const n = (step.trancheIndex ?? 0) + 1;
      if (judge) {
        step.title = `Sale #${n} paper fill`;
        step.lines[1] = step.lines[1]?.replace("paper, at the live quote", "paper, at the planned price. The devnet memo is the signature.") ?? "";
      } else {
        step.title = `Sale #${n} sent to Jupiter`;
        step.lines[1] = step.lines[1]?.replace(" · live", " · live. These are the planned proceeds. The explorer link shows the swap itself.") ?? "";
      }
    }
    if (step.eventType === "fill_recorded" && step.stage === "score") {
      const note = notes.get(step.eventId);
      if (note) step.lines = [note];
    }
    return step;
  });
  return { stages: REPLAY_STAGES, steps };
}
