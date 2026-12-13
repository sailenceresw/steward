import { describe, expect, it } from "vitest";
import { bucketStart, groupCandles, changePct, priceDomain, slotAt } from "./chart";
import type { Candle } from "./types";

const c = (t: number, o: number, h: number, l: number, close: number, v = 1): Candle => [t, o, h, l, close, v];
const series = [c(1, 1, 2, 0.5, 1.5), c(2, 1.5, 3, 1, 2), c(3, 2, 2.5, 1.5, 1.8), c(4, 1.8, 4, 1.7, 3), c(5, 3, 3.5, 2, 2)];

describe("groupCandles", () => {
  it("cuts buckets on the clock and keeps open, high, low, close and volume", () => {
    const minutes = [c(60, 1, 2, 0.5, 1.5), c(120, 1.5, 3, 1, 2), c(180, 2, 2.5, 1.5, 1.8), c(300, 1.8, 4, 1.7, 3)];
    expect(groupCandles(minutes, 120)).toEqual([c(0, 1, 2, 0.5, 1.5, 1), c(120, 1.5, 3, 1, 1.8, 2), c(240, 1.8, 4, 1.7, 3, 1)]);
  });
});

describe("calendar buckets", () => {
  const at = (iso: string) => Date.parse(iso) / 1000;

  it("starts weeks on Monday and months and years on the first, in UTC", () => {
    const sunday = at("2026-12-13T17:00:00Z");
    expect(bucketStart(sunday, "week")).toBe(at("2026-12-07T00:00:00Z"));
    expect(bucketStart(at("2026-12-14T00:00:00Z"), "week")).toBe(at("2026-12-14T00:00:00Z"));
    expect(bucketStart(sunday, "month")).toBe(at("2026-12-01T00:00:00Z"));
    expect(bucketStart(sunday, "year")).toBe(at("2026-01-01T00:00:00Z"));
  });
});

describe("chart geometry", () => {
  it("pads the price range and gives a flat series height", () => {
    const [lo, hi] = priceDomain(series);
    expect(lo).toBeLessThan(0.5);
    expect(hi).toBeGreaterThan(4);
    const [flatLo, flatHi] = priceDomain([c(1, 2, 2, 2, 2)]);
    expect(flatHi).toBeGreaterThan(flatLo);
  });

  it("finds the touched candle and stays inside the series", () => {
    expect(slotAt(0, 100, 5)).toBe(0);
    expect(slotAt(50, 100, 5)).toBe(2);
    expect(slotAt(500, 100, 5)).toBe(4);
    expect(slotAt(-5, 100, 5)).toBe(0);
    expect(slotAt(10, 100, 0)).toBe(-1);
  });

  it("reports the change over the range", () => {
    expect(changePct(series)).toBe(100);
    expect(changePct([])).toBeNull();
  });
});
