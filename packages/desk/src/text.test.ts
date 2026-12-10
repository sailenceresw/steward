import { describe, expect, it } from "vitest";
import { evaluateAlert } from "./retain";
import { usdText } from "./text";

describe("usdText", () => {
  it("writes dollars a person can read, never with an exponent", () => {
    expect(usdText(192168.4433)).toBe("$192,168");
    expect(usdText(1959.2234)).toBe("$1,959");
    expect(usdText(662.0712)).toBe("$662.07");
    expect(usdText(0.000001897234)).toBe("$0.000001897");
    expect(usdText(1.897e-7)).toBe("$0.0000001897");
    expect(usdText(0)).toBe("$0");
    expect(usdText(null)).toBe("unknown");
  });
});

describe("alert text", () => {
  it("rounds prices and pool reserves", () => {
    const hits = evaluateAlert(
      { belowUsd: 0.000002, liquidityDropPct: 10, baselineReserveUsd: 192168.4433 },
      { priceUsd: 0.000001897234, reserveUsd: 168000.12 },
    );
    expect(hits.map((hit) => hit.detail)).toEqual([
      "Price $0.000001897 is at or below $0.000002",
      "Pool reserve fell 12.6% from $192,168 to $168,000",
    ]);
  });
});
