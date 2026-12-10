import { describe, expect, it } from "vitest";
import { formatValue } from "../src/format";

describe("formatValue", () => {
  it("never writes a number with an exponent", () => {
    expect(formatValue(0.000001897234, "price")).toBe("$0.000001897");
    expect(formatValue(1.897e-7, "price")).toBe("$0.0000001897");
    expect(formatValue(0.00042, "usd")).toBe("$0.00042");
    expect(formatValue(683_320_000, "tokens")).toBe("683.32M");
    expect(formatValue(0.99996, "price")).toBe("$1");
  });
});
