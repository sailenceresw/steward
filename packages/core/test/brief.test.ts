import { describe, expect, it } from "vitest";
import { briefMessage, weeklyBrief } from "../src/brief";
import { makeSource, sourced } from "../src/provenance";
import type { ExitReport, HoldingReport } from "../src/report";

const src = makeSource("coingecko", "/test", {}, "2026-12-01T00:00:00.000Z");
const v = <T>(x: T) => sourced(x, src, "x");

type H = { mint: string; symbol: string; marked: number; realisable: number | null; haircutBps: number | null; days: number | null; alarm?: boolean };

function holding(h: H): HoldingReport {
  return {
    mint: h.mint,
    symbol: h.symbol,
    name: h.symbol,
    decimals: 6,
    coingeckoCoinId: null,
    poolAddress: null,
    values: {
      marked: v(h.marked),
      realisable: v(h.realisable),
      haircut: v(h.haircutBps),
      daysToExit: v(h.days),
    } as unknown as HoldingReport["values"],
    holderAlarm: h.alarm ?? false,
    flags: [],
    curve: null,
    profile: null,
    evidence: [],
    errors: [],
  };
}

function report(scanId: string, hs: H[]): ExitReport {
  const marked = hs.reduce((a, h) => a + h.marked, 0);
  const realisable = hs.reduce((a, h) => a + (h.realisable ?? 0), 0);
  return {
    scanId,
    wallet: "9nXDunV8eNvYSVys7JSBkm2hz9Q79Q3EYeko19srVeMC",
    builtAt: "2026-12-01T00:00:00.000Z",
    params: { maxImpactBps: 200, maxParticipationPct: 10 } as ExitReport["params"],
    holdings: hs.map(holding),
    skipped: [],
    totals: { marked: v(marked), realisable: v(realisable) },
    balanceSource: "coingecko",
  };
}

const lastWeek = report("a", [
  { mint: "W", symbol: "WIF", marked: 1000, realisable: 980, haircutBps: 200, days: 0.2 },
  { mint: "P", symbol: "POP", marked: 500, realisable: 450, haircutBps: 1000, days: 1 },
  { mint: "O", symbol: "OLD", marked: 100, realisable: 90, haircutBps: 1000, days: 0.5 },
]);

const thisWeek = report("b", [
  { mint: "W", symbol: "WIF", marked: 1000, realisable: 975, haircutBps: 250, days: 0.25 },
  { mint: "P", symbol: "POP", marked: 400, realisable: 240, haircutBps: 4000, days: 3, alarm: true },
  { mint: "N", symbol: "NEW", marked: 50, realisable: 49, haircutBps: 200, days: 0.1 },
]);

describe("weekly brief", () => {
  it("flags what got harder to sell, worst first, and leaves steady tokens alone", () => {
    const b = weeklyBrief(lastWeek, thisWeek);
    expect(b.fromScanId).toBe("a");
    expect(b.toScanId).toBe("b");
    const pop = b.lines[0];
    expect(pop.symbol).toBe("POP");
    expect(pop.reasons).toEqual([
      "top holders started selling",
      "selling at once now loses 40.0%, up from 10.0%",
      "a clean exit now takes 3.0 days, up from 1.0 days",
    ]);
    expect(b.lines.find((l) => l.symbol === "WIF")!.reasons).toEqual([]);
    expect(b.lines.find((l) => l.symbol === "NEW")!.status).toBe("new");
    expect(b.lines.find((l) => l.symbol === "OLD")!.status).toBe("gone");
  });

  it("measures how much paper value would survive a sale today, this week and last", () => {
    const b = weeklyBrief(lastWeek, thisWeek);
    expect(b.markedNow).toBe(1450);
    expect(b.realisableNow).toBe(1264);
    expect(b.keepPctNow).toBeCloseTo((1264 / 1450) * 100);
    expect(b.keepPctBefore).toBeCloseTo((1520 / 1600) * 100);
  });

  it("notices a token that lost its clean exit and one whose holders stopped selling", () => {
    const before = report("a", [{ mint: "X", symbol: "X", marked: 100, realisable: 90, haircutBps: 1000, days: 2, alarm: true }]);
    const now = report("b", [{ mint: "X", symbol: "X", marked: 100, realisable: 88, haircutBps: 1200, days: null }]);
    expect(weeklyBrief(before, now).lines[0].reasons).toEqual(["no clean exit at your limits any more", "holder selling has stopped"]);
  });

  it("still works for a first brief with no earlier report", () => {
    const b = weeklyBrief(null, thisWeek);
    expect(b.keepPctBefore).toBeNull();
    expect(b.lines.every((l) => l.status === "new")).toBe(true);
    expect(b.lines.find((l) => l.symbol === "POP")!.reasons).toEqual(["top holders started selling", "selling at once loses 40.0%"]);
  });
});

describe("brief message", () => {
  it("reads as plain sentences with the report link, and escapes token symbols", () => {
    const now = report("b", [{ mint: "Z", symbol: "<Z>", marked: 200, realisable: 100, haircutBps: 5000, days: null }]);
    const text = briefMessage(weeklyBrief(lastWeek, now), "https://steward.test/report/b");
    expect(text).toContain("<b>Weekly exit brief</b> for 9nXD…VeMC");
    expect(text).toContain("On paper $200.00. Selling everything today would bring about $100.00 (50.0% of paper value).");
    expect(text).toContain("Last week it was 95.0%.");
    expect(text).toContain("<b>&lt;Z&gt;</b>: selling at once loses 50.0%");
    expect(text).toContain("No longer held: WIF, POP, OLD.");
    expect(text.endsWith("Full report and exit plans: https://steward.test/report/b")).toBe(true);
  });

  it("says so plainly when nothing got harder to sell", () => {
    const text = briefMessage(weeklyBrief(lastWeek, lastWeek), "u");
    expect(text).toContain("About the same share as last week.");
    expect(text).toContain("Nothing in this wallet got harder to sell this week.");
  });
});
