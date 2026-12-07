import { describe, expect, it } from "vitest";
import {
  DEADLINE_MARGIN_MS,
  SLIPPAGE_CEILING_BPS,
  obfuscateSchedule,
  publicRunState,
  reduceRun,
  roundToHour,
  saleWindow,
  scheduleOffsetMinutes,
  slippageFor,
  type StewardEvent,
  type Tranche,
} from "../src";

const HOUR = 3_600_000;
const start = Date.parse("2026-12-01T10:00:00.000Z");
const tranches = (sizes: number[]): Tranche[] => sizes.map((sizeTokens, index) => ({ index, at: new Date(start + (index + 1) * HOUR).toISOString(), sizeTokens, expectedImpactBps: 10, poolAddress: "P" }));
/** Deterministic test seeds. In the app they come from an HMAC keyed with the schedule secret. */
const seedsFrom = (salt: number, n: number) => Array.from({ length: n }, (_, i) => Uint8Array.from({ length: 32 }, (_, j) => (salt * 131 + i * 17 + j * 29) % 256));
const base = (sizes: number[], salt = 1, cap = 1e12) => ({
  tranches: tranches(sizes),
  seeds: seedsFrom(salt, sizes.length),
  nowMs: start,
  deadlineMs: start + (sizes.length + 2) * HOUR,
  capTokensAt: () => cap,
});
const sum = (t: Tranche[]) => t.reduce((a, x) => a + x.sizeTokens, 0);

describe("schedule obfuscation", () => {
  it("gives the same schedule for the same seeds", () => {
    expect(obfuscateSchedule(base([100, 200, 300]))).toEqual(obfuscateSchedule(base([100, 200, 300])));
  });

  it("gives a different schedule for different seeds", () => {
    const a = obfuscateSchedule(base([100, 200, 300], 1));
    const b = obfuscateSchedule(base([100, 200, 300], 2));
    expect(a.map((t) => t.at)).not.toEqual(b.map((t) => t.at));
    expect(a.map((t) => t.sizeTokens)).not.toEqual(b.map((t) => t.sizeTokens));
  });

  it("moves each tranche 7 to 12 minutes earlier or later and keeps sizes within about 10%", () => {
    const input = base(new Array(40).fill(100), 3);
    const out = obfuscateSchedule(input);
    const signs = new Set<number>();
    out.forEach((t, i) => {
      const minutes = (Date.parse(t.at) - Date.parse(input.tranches[i].at)) / 60_000;
      expect(Math.abs(minutes)).toBeGreaterThanOrEqual(7);
      expect(Math.abs(minutes)).toBeLessThanOrEqual(12);
      // ISO times keep milliseconds only.
      expect(minutes).toBeCloseTo(scheduleOffsetMinutes(input.seeds[i]), 4);
      signs.add(Math.sign(minutes));
      // Rescaling to the total can stretch the 10% band a little, never far.
      expect(Math.abs(t.sizeTokens / 100 - 1)).toBeLessThan(0.12);
    });
    expect(signs).toEqual(new Set([1, -1]));
  });

  it("keeps the sizes adding up to the planned total", () => {
    for (const salt of [1, 2, 3, 4, 5]) {
      const out = obfuscateSchedule(base([1234.5, 99.25, 5000, 17, 640], salt));
      expect(sum(out)).toBeCloseTo(1234.5 + 99.25 + 5000 + 17 + 640, 9);
    }
  });

  it("never goes over the cap, moving the excess to tranches with room", () => {
    // A cap just above the planned size: a +10% draw would cross it.
    const input = { ...base([100, 100, 100, 100], 4), capTokensAt: () => 101 };
    const out = obfuscateSchedule(input);
    for (const t of out) expect(t.sizeTokens).toBeLessThanOrEqual(101 + 1e-9);
    expect(sum(out)).toBeCloseTo(400, 9);
    // A cap that differs by hour applies at both the planned and the moved time.
    const byHour = (ms: number) => (new Date(ms).getUTCHours() % 2 ? 150 : 1e9);
    const out2 = obfuscateSchedule({ ...base([100, 100, 100, 100, 100], 6), capTokensAt: byHour });
    out2.forEach((t, i) => expect(t.sizeTokens).toBeLessThanOrEqual(Math.min(byHour(Date.parse(tranches([0, 0, 0, 0, 0])[i].at)), byHour(Date.parse(t.at))) + 1e-9));
    expect(sum(out2)).toBeCloseTo(500, 9);
  });

  it("keeps the plan whole, times and sizes, when the caps cannot hold the total", () => {
    const input = { ...base([100, 100], 2), capTokensAt: () => 90 };
    const out = obfuscateSchedule(input);
    expect(out.map((t) => t.sizeTokens)).toEqual([100, 100]);
    expect(out.map((t) => t.at)).toEqual(input.tranches.map((t) => t.at));
  });

  it("clamps times to now and to the deadline", () => {
    // The first tranche is due now and the last sits on the deadline.
    const t: Tranche[] = [
      { index: 0, at: new Date(start).toISOString(), sizeTokens: 10, expectedImpactBps: 1, poolAddress: "P" },
      { index: 1, at: new Date(start + 3 * HOUR).toISOString(), sizeTokens: 10, expectedImpactBps: 1, poolAddress: "P" },
    ];
    for (const salt of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const out = obfuscateSchedule({ tranches: t, seeds: seedsFrom(salt, 2), nowMs: start, deadlineMs: start + 3 * HOUR, capTokensAt: () => 1e9 });
      out.forEach((x, i) => {
        expect(Date.parse(x.at)).toBeGreaterThanOrEqual(start);
        // Never later than planned unless the new time is well before the deadline.
        const moved = Date.parse(x.at);
        const planned = Date.parse(t[i].at);
        if (moved > planned) expect(moved).toBeLessThanOrEqual(start + 3 * HOUR - DEADLINE_MARGIN_MS);
        expect(moved).toBeLessThanOrEqual(start + 3 * HOUR);
      });
    }
  });

  it("never moves a sale later when that would leave less than one hourly tick before the deadline", () => {
    // Last tranche 30 minutes before the deadline: a later move would risk missing the last tick.
    const last: Tranche[] = [{ index: 0, at: new Date(start + 2 * HOUR + 30 * 60_000).toISOString(), sizeTokens: 10, expectedImpactBps: 1, poolAddress: "P" }];
    for (let salt = 1; salt <= 40; salt++) {
      const out = obfuscateSchedule({ tranches: last, seeds: seedsFrom(salt, 1), nowMs: start, deadlineMs: start + 3 * HOUR, capTokensAt: () => 1e9 });
      expect(Date.parse(out[0].at)).toBeLessThanOrEqual(Date.parse(last[0].at));
    }
  });

  it("refreshes each tranche's expected impact for its new size", () => {
    const out = obfuscateSchedule({ ...base([100, 200]), impactAt: (tokens) => tokens / 10 });
    out.forEach((t) => expect(t.expectedImpactBps).toBeCloseTo(t.sizeTokens / 10, 9));
  });

  it("refuses seeds that are missing or too short", () => {
    expect(() => obfuscateSchedule({ ...base([1, 2]), seeds: seedsFrom(1, 1) })).toThrow(/one schedule seed per tranche/);
    expect(() => obfuscateSchedule({ ...base([1]), seeds: [new Uint8Array(4)] })).toThrow(/too short/);
  });
});

describe("slippage from the fresh quote", () => {
  it("uses the quote's estimate up to the 1% ceiling and refuses above it", () => {
    expect(SLIPPAGE_CEILING_BPS).toBe(100);
    expect(slippageFor(37.2)).toMatchObject({ ok: true, bps: 38 });
    expect(slippageFor(100)).toMatchObject({ ok: true, bps: 100 });
    const over = slippageFor(101);
    expect(over).toMatchObject({ ok: false, bps: 101 });
    expect(over.detail).toBe("Jupiter's slippage estimate for this sale is 101 bps, over the 100 bps ceiling");
  });

  it("falls back to 50 bps when the quote has no estimate, and says so", () => {
    const r = slippageFor(null);
    expect(r).toMatchObject({ ok: true, bps: 50 });
    expect(r.detail).toContain("the quote gave no estimate");
  });
});

describe("what the public run page shows", () => {
  const ev = (type: string, payload: unknown, position: number): StewardEvent => ({ id: `e${position}`, run_id: "r", type: type as StewardEvent["type"], payload, created_at: "2026-12-01T10:00:00.000Z", position });
  const mandate = { tokenMint: "M", sellFraction: 1, deadlineHours: 4, maxImpactBps: 200, maxParticipationPct: 10, mode: "paper" as const };
  const moved = [
    { index: 0, at: "2026-12-01T10:51:00.000Z", sizeTokens: 10, expectedImpactBps: 1, poolAddress: "P" },
    { index: 1, at: "2026-12-01T12:09:00.000Z", sizeTokens: 10, expectedImpactBps: 1, poolAddress: "P" },
  ];
  const s = reduceRun("r", [ev("mandate_confirmed", { mandate, wallet: "W" }, 0), ev("plan_created", { plan: { tranches: moved, targetTokens: 20, plannedTokens: 20, shortfallTokens: 0, impactCapTokens: 1e9, slotsConsidered: 4, deadline: "2026-12-01T14:00:00.000Z" }, context: {} }, 1)]);

  it("shows upcoming sales at their planned hour, not the moved minute", () => {
    const p = publicRunState(s, "2026-12-01T10:30:00.000Z");
    expect(p.tranches.map((t) => t.at)).toEqual(["2026-12-01T11:00:00.000Z", "2026-12-01T12:00:00.000Z"]);
    expect(p.plan!.tranches.map((t) => t.at)).toEqual(["2026-12-01T11:00:00.000Z", "2026-12-01T12:00:00.000Z"]);
    // The owner's state is untouched.
    expect(s.tranches[0].at).toBe("2026-12-01T10:51:00.000Z");
  });

  it("shows upcoming sales as an even share of what is left, not their varied sizes", () => {
    const varied = [
      { ...moved[0], sizeTokens: 10.9 },
      { ...moved[1], sizeTokens: 9.1 },
    ];
    const v = reduceRun("r", [ev("mandate_confirmed", { mandate, wallet: "W" }, 0), ev("plan_created", { plan: { tranches: varied, targetTokens: 20, plannedTokens: 20, shortfallTokens: 0, impactCapTokens: 1e9, slotsConsidered: 4, deadline: "2026-12-01T14:00:00.000Z" }, context: {} }, 1)]);
    const p = publicRunState(v, "2026-12-01T10:30:00.000Z");
    expect(p.tranches.map((t) => t.sizeTokens)).toEqual([10, 10]);
    expect(p.plan!.tranches.map((t) => t.sizeTokens)).toEqual([10, 10]);
    expect(v.tranches.map((t) => t.sizeTokens)).toEqual([10.9, 9.1]);
  });

  it("leaves sales that are already due as they are", () => {
    const p = publicRunState(s, "2026-12-01T11:00:00.000Z");
    expect(p.tranches[0].at).toBe("2026-12-01T10:51:00.000Z");
    expect(roundToHour("2026-12-01T12:09:00.000Z")).toBe("2026-12-01T12:00:00.000Z");
  });

  it("describes the next sale as a window", () => {
    expect(saleWindow("2026-12-01T11:00:00.000Z", "2026-12-01T10:30:00.000Z")).toBe("within the next hour");
    // A planned hour 55 minutes away could really be 67 minutes away.
    expect(saleWindow("2026-12-01T11:00:00.000Z", "2026-12-01T10:05:00.000Z")).toBe("in about 1 hour");
    expect(saleWindow("2026-12-01T14:00:00.000Z", "2026-12-01T10:30:00.000Z")).toBe("in about 4 hours");
    expect(saleWindow("2026-12-01T10:00:00.000Z", "2026-12-01T10:30:00.000Z")).toBe("due now");
  });
});
