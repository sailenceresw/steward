import { describe, expect, it } from "vitest";
import { exitWindow, summarizeLaunchStudy } from "../src/launch-study";
import type { Candle } from "../src/types";

const H = 3600;
/** One candle per hour from t=0 with the given USD volumes; price peaks where `peakAt` says. */
function candles(volumes: number[], peakAt = 0, lastClose = 1): Candle[] {
  return volumes.map((v, i) => [i * H, 1, i === peakAt ? 10 : 1, 1, i === volumes.length - 1 ? lastClose : 1, v]);
}
const p = { positionUsd: 1000, participationPct: 10, windowHours: 3 };

describe("exit window", () => {
  it("closes at the last hour the trailing volume could still absorb the position", () => {
    // Needs $10,000 over 3 hours. Open at hours 0 to 4, then volume dries up for good.
    const w = exitWindow(candles([10_000, 5_000, 0, 0, 0, 100, 100, 100, 0, 0], 1, 0.5), p)!;
    expect(w.neverOpen).toBe(false);
    expect(w.stillOpen).toBe(false);
    expect(w.hoursOpen).toBe(3);
    expect(w.hoursToPeak).toBe(1);
    expect(w.drawdownPct).toBeCloseTo(-95);
  });

  it("counts a window that reopens later as open until its final close", () => {
    const w = exitWindow(candles([20_000, 0, 0, 0, 0, 20_000, 0, 0, 0, 0]), p)!;
    expect(w.hoursOpen).toBe(8);
  });

  it("says when a token never had a clean exit, and when it still has one", () => {
    expect(exitWindow(candles([100, 100, 100, 100]), p)).toMatchObject({ neverOpen: true, hoursOpen: 0, stillOpen: false });
    expect(exitWindow(candles([0, 0, 20_000]), p)).toMatchObject({ stillOpen: true, hoursOpen: null });
    expect(exitWindow([], p)).toBeNull();
  });
});

describe("launch study summary", () => {
  it("counts closes within a day, three days and a week, and takes medians", () => {
    const rows = [
      exitWindow(candles([100, 100]), p)!, // never open
      exitWindow(candles([20_000, ...Array(40).fill(0)]), p)!, // open 3 hours
      exitWindow(candles([...Array(50).fill(5_000), ...Array(10).fill(0)]), p)!, // open about 52 hours
      exitWindow(candles([0, 0, 20_000]), p)!, // still open
    ];
    const s = summarizeLaunchStudy(rows);
    expect(s).toMatchObject({ tokens: 4, neverOpen: 1, stillOpen: 1, closedWithin: { h24: 2, h72: 3, d7: 3 } });
    expect(s.medianHoursOpen).toBe(3);
  });
});
