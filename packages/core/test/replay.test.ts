import { describe, expect, it } from "vitest";
import { EVENT_TYPES, GUARD_ORDER, replaySteps, type StewardEvent } from "../src";

const ev = (position: number, type: StewardEvent["type"], payload: unknown): StewardEvent => ({ id: `e${position}`, run_id: "R", type, payload, created_at: `2026-12-01T00:0${position}:00.000Z`, position });
const trail = (failAt?: string) => {
  const out: Array<{ guard: string; pass: boolean; detail: string }> = [];
  for (const g of GUARD_ORDER) {
    out.push({ guard: g, pass: g !== failAt, detail: g === failAt ? "tranche $500.00 is more than 10.0% of last hour volume $1,000.00" : "ok" });
    if (g === failAt) break;
  }
  return out;
};

const mandate = { tokenMint: "M", sellFraction: 0.5, deadlineHours: 24, maxImpactBps: 200, maxParticipationPct: 10, mode: "paper", trigger: { priceAboveUsd: 2, watchHours: 48 } };
const plan = { tranches: [{ index: 0, at: "2026-12-01T14:00:00.000Z", sizeTokens: 1000, expectedImpactBps: 35 }, { index: 1, at: "2026-12-01T18:00:00.000Z", sizeTokens: 1000, expectedImpactBps: 40 }], targetTokens: 2000, plannedTokens: 2000, shortfallTokens: 0, deadline: "2026-12-02T00:00:00.000Z" };
const events: StewardEvent[] = [
  ev(0, "mandate_confirmed", { mandate, wallet: "9nXDunV8eNvYSVys7JSBkm2hz9Q79Q3EYeko19srVeMC", ruleText: "sell half when it doubles" }),
  ev(1, "plan_created", { plan, context: { symbol: "CYPH" } }),
  ev(2, "tick", { at: "2026-12-01T01:00:00.000Z", watch: { note: "pool $1.77, Jupiter $1.75 against a take-profit at $2" } }),
  ev(3, "plan_created", { plan, context: { symbol: "CYPH" }, triggered: { at: "2026-12-01T02:00:00.000Z", reason: "price rose above the take-profit level of $2" } }),
  ev(4, "proposal", { at: "2026-12-01T14:00:00.000Z", trancheIndex: 0, proposal: { action: "slow", reason: "volume is thin this hour" }, applied: { action: "slow" }, by: "rules" }),
  ev(5, "guard_blocked", { at: "2026-12-01T14:00:00.000Z", trancheIndex: 0, result: { pass: false, guard: "participationCap", reason: "tranche $500.00 is more than 10.0% of last hour volume $1,000.00", action: "block" }, trail: trail("participationCap"), skipped: false }),
  ev(6, "tranche_sent", { at: "2026-12-01T15:00:00.000Z", trancheIndex: 0, sizeTokens: 1000, guardTrail: trail() }),
  ev(7, "fill_recorded", { at: "2026-12-01T15:00:01.000Z", trancheIndex: 0, mode: "paper", tokensSold: 1000, usdReceived: 2050, fillPriceUsd: 2.05, benchmark: { bps: 12.5, vwapUsd: 2.0474, windowSeconds: 120 }, signature: null }),
  ev(8, "run_finished", { at: "2026-12-01T19:00:00.000Z", reason: "all tranches done", soldTokens: 1000, proceedsUsd: 2050 }),
];

describe("trade replay", () => {
  const steps = replaySteps(events);

  it("plays the log in order, one or two steps per event, each tied to a real event", () => {
    expect(steps.map((s) => s.stage)).toEqual(["rule", "mandate", "plan", "mandate", "plan", "plan", "checks", "checks", "fill", "score", "receipt"]);
    for (const s of steps) {
      expect(EVENT_TYPES).toContain(s.eventType);
      expect(events.find((e) => e.id === s.eventId)?.type).toBe(s.eventType);
    }
    expect([...steps.map((s) => s.position)]).toEqual([...steps.map((s) => s.position)].sort((a, b) => a - b));
  });

  it("reads every figure from the events", () => {
    expect(steps[1].lines).toContain("CYPH: sell 50.0% within 24 h");
    expect(steps[1].lines.join(" ")).toContain("Waits when the price rises above $2");
    expect(steps[2].lines).toContain("#1 around 12-01 14:00 UTC: 1,000 CYPH, est. impact 35 bps");
    expect(steps[4].title).toBe("Trigger fired: plan rebuilt");
    expect(steps[8].lines[0]).toBe("1,000 CYPH for $2,050.00");
    expect(steps[9].title).toBe("Score: +13 bps against the pool");
    expect(steps[10].lines[0]).toBe("Sold 1,000 CYPH for $2,050.00");
  });

  it("lights the checks green up to a block, red at it, and dark after it", () => {
    const held = steps[6];
    expect(held.title).toBe("Sale #1 held back by Volume share");
    expect(held.lamps!.map((l) => l.state)).toEqual(["pass", "pass", "pass", "pass", "pass", "fail", "idle", "idle"]);
    expect(steps[7].lamps!.every((l) => l.state === "pass")).toBe(true);
    expect(steps[7].lamps).toHaveLength(8);
  });

  it("links live fills to Solana Explorer and leaves paper fills unlinked", () => {
    expect(steps[8].link).toBeNull();
    const live = replaySteps([...events.slice(0, 7), ev(7, "fill_recorded", { ...events[7].payload, mode: "live", signature: "5sig" }), events[8]]);
    expect(live.find((s) => s.stage === "fill")?.link).toBe("https://explorer.solana.com/tx/5sig");
    expect(live.at(-1)?.link).toBe("https://explorer.solana.com/tx/5sig");
  });

  it("says when a check could not run, instead of claiming all eight passed", () => {
    const amber = trail().map((x) => (x.guard === "lpPull" ? { ...x, unavailable: true, detail: "check unavailable" } : x));
    const s = replaySteps([...events.slice(0, 6), ev(6, "tranche_sent", { at: "2026-12-01T15:00:00.000Z", trancheIndex: 0, sizeTokens: 1000, guardTrail: amber })]);
    expect(s.find((x) => x.eventType === "tranche_sent")!.title).toBe("Sale #1 passes, 1 check could not run");
    expect(steps.find((x) => x.eventType === "tranche_sent")!.title).toBe("Sale #1 passes all eight checks");
    const seven = trail().filter((x) => x.guard !== "lpPull");
    const old = replaySteps([...events.slice(0, 6), ev(6, "tranche_sent", { at: "2026-12-01T15:00:00.000Z", trancheIndex: 0, sizeTokens: 1000, guardTrail: seven })]);
    expect(old.find((x) => x.eventType === "tranche_sent")!.title).toBe("Sale #1 passes all 7 checks that ran");
  });

  it("shows an even share per sale when the schedule was moved, not the varied sizes", () => {
    const varied = { ...plan, tranches: [{ ...plan.tranches[0], sizeTokens: 1083.2 }, { ...plan.tranches[1], sizeTokens: 916.8 }] };
    const s = replaySteps([events[0], ev(1, "plan_created", { plan: varied, context: { symbol: "CYPH", schedule: { obfuscated: true, note: "moved" } } })]);
    const lines = s.find((x) => x.eventType === "plan_created")!.lines.join(" | ");
    expect(lines).not.toMatch(/1,083|916/);
    expect(lines).toMatch(/about 1,000/);
  });

  it("returns nothing for an empty log", () => {
    expect(replaySteps([])).toEqual([]);
  });
});

describe("repeated holds", () => {
  it("folds the same hold, tick after tick, into one step with a count", () => {
    const block = (i: number) => [
      ev(10 + i * 3, "tick", { at: `2026-12-01T15:0${i}:00.000Z`, trancheIndex: 1 }),
      ev(11 + i * 3, "proposal", { at: "x", trancheIndex: 1, proposal: { action: "continue", reason: "" }, applied: { action: "continue" }, by: "rules" }),
      ev(12 + i * 3, "guard_blocked", { at: `2026-12-01T15:0${i}:00.000Z`, trancheIndex: 1, result: { pass: false, guard: "participationCap", reason: "too big for the hour", action: "block" }, trail: trail("participationCap"), skipped: false }),
    ];
    const steps = replaySteps([...events.slice(0, 2), ...block(0), ...block(1), ...block(2)]);
    const held = steps.filter((s) => s.eventType === "guard_blocked");
    expect(held).toHaveLength(1);
    expect(held[0].lines[1]).toBe("Checked 3 times in a row, held each time; last check 12-01 15:02 UTC");
    expect(steps.filter((s) => s.eventType === "proposal")).toHaveLength(1);
  });
});
