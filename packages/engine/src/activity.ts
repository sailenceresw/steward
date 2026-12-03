import type { EventType } from "@steward/core";
import { getAdapters, type EventSummary, type SummaryFields } from "@steward/adapters";

export type ActivityKind = "report" | "run" | "fill" | "held" | "supervisor" | "control" | "finished";

/** One line of the desk feed. Figures here are copied from stored events, never computed by an agent. */
export type ActivityItem = {
  at: string;
  kind: ActivityKind;
  runId: string;
  symbol: string | null;
  trancheIndex: number | null;
  /** Short machine code: guard name, supervisor action, control action or finish reason. */
  code: string | null;
  usd: number | null;
  mode: string | null;
  by: string | null;
  skipped: boolean;
  wallet: string | null;
};

const FEEDS: Array<{ type: EventType; kind: ActivityKind; fields: SummaryFields }> = [
  { type: "report_built", kind: "report", fields: { wallet: ["wallet"] } },
  { type: "plan_created", kind: "run", fields: { symbol: ["context", "symbol"], wallet: ["context", "wallet"] } },
  { type: "fill_recorded", kind: "fill", fields: { tranche: ["trancheIndex"], usd: ["usdReceived"], mode: ["mode"] } },
  { type: "guard_blocked", kind: "held", fields: { tranche: ["trancheIndex"], code: ["result", "guard"], skipped: ["skipped"] } },
  { type: "proposal", kind: "supervisor", fields: { tranche: ["trancheIndex"], code: ["applied", "action"], by: ["by"] } },
  { type: "run_control", kind: "control", fields: { code: ["action"] } },
  { type: "run_finished", kind: "finished", fields: { code: ["reason"] } },
];

const str = (v: unknown) => (typeof v === "string" && v ? v : null);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** The latest events across every run and report, newest first. Reads a few fields per event only. */
export async function recentActivity(limit = 14): Promise<ActivityItem[]> {
  const store = getAdapters().store;
  const per = Math.max(limit, 10);
  const lists = await Promise.all(FEEDS.map((f) => store.listSummaries(f.type, f.type === "plan_created" ? 200 : per, f.fields).catch(() => [] as EventSummary[])));
  const symbols = new Map<string, string>();
  for (const r of lists[FEEDS.findIndex((f) => f.type === "plan_created")]) if (str(r.symbol)) symbols.set(r.run_id, String(r.symbol));
  const items: ActivityItem[] = [];
  FEEDS.forEach((f, i) => {
    const rows = f.type === "plan_created" ? lists[i].slice(0, per) : lists[i];
    for (const r of rows) {
      // The run's own record of a stale cancel is noise in a desk feed.
      if (f.kind === "control" && r.code === "cancel_signature") continue;
      items.push({
        at: r.created_at,
        kind: f.kind,
        runId: r.run_id,
        symbol: symbols.get(r.run_id) ?? str(r.symbol),
        trancheIndex: num(r.tranche),
        code: str(r.code),
        usd: num(r.usd),
        mode: str(r.mode),
        by: str(r.by),
        skipped: r.skipped === true,
        wallet: str(r.wallet),
      });
    }
  });
  return items.sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit);
}
