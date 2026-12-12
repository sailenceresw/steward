import { describe, expect, it } from "vitest";
import { SWAP_EXPIRES_MS, swapVerdict } from "./settle";

describe("swapVerdict", () => {
  it("counts a swap as sold only once it is confirmed without an error", () => {
    expect(swapVerdict({ err: null, confirmationStatus: "confirmed" }, 0)).toBe("landed");
    expect(swapVerdict({ err: null, confirmationStatus: "finalized" }, 0)).toBe("landed");
    expect(swapVerdict({ err: null, confirmationStatus: "processed" }, 0)).toBe("waiting");
  });

  it("does not count a swap the chain rejected, for example for slippage", () => {
    expect(swapVerdict({ err: { InstructionError: [4, { Custom: 6001 }] }, confirmationStatus: "confirmed" }, 0)).toBe("failed");
    expect(swapVerdict({ err: { InstructionError: [4, { Custom: 6001 }] }, confirmationStatus: "processed" }, 0)).toBe("waiting");
  });

  it("gives up on an unseen swap only after it can no longer land", () => {
    expect(swapVerdict(null, 90_000)).toBe("waiting");
    expect(swapVerdict(null, SWAP_EXPIRES_MS - 1)).toBe("waiting");
    expect(swapVerdict(null, SWAP_EXPIRES_MS)).toBe("dropped");
  });
});
