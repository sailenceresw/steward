import { describe, expect, it } from "vitest";
import { cleanupPlan, closeCheck, type TokenAccountRecord } from "../src";

const W = "9nXDunV8eNvYSVys7JSBkm2hz9Q79Q3EYeko19srVeMC";
const acc = (o: Partial<TokenAccountRecord>): TokenAccountRecord => ({
  address: "A",
  programId: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  mint: "M",
  owner: W,
  amountRaw: "0",
  lamports: 1_488_440,
  closeAuthority: null,
  isNative: false,
  withheldRaw: null,
  confidential: false,
  ...o,
});

describe("wallet cleanup", () => {
  it("closes only empty accounts the wallet can sign for", () => {
    expect(closeCheck(acc({}), W)).toEqual({ ok: true });
    expect(closeCheck(acc({ closeAuthority: W }), W)).toEqual({ ok: true });
    expect(closeCheck(acc({ closeAuthority: "Other" }), W)).toMatchObject({ ok: false, reason: "another wallet holds the close authority" });
    expect(closeCheck(acc({ withheldRaw: "12" }), W).ok).toBe(false);
    expect(closeCheck(acc({ withheldRaw: "0" }), W).ok).toBe(true);
    expect(closeCheck(acc({ confidential: true }), W).ok).toBe(false);
    expect(closeCheck(acc({ owner: "Other" }), W).ok).toBe(false);
  });

  it("leaves holdings alone, lists skipped accounts with reasons, and batches the rest largest first", () => {
    const list = [
      acc({ address: "HOLD", amountRaw: "5" }),
      acc({ address: "SKIP", closeAuthority: "Other" }),
      ...Array.from({ length: 23 }, (_, i) => acc({ address: `E${String(i).padStart(2, "0")}`, lamports: 1_000_000 + i })),
    ];
    const p = cleanupPlan(list, W);
    expect(p.holding).toBe(1);
    expect(p.skipped).toEqual([{ address: "SKIP", mint: "M", lamports: 1_488_440, reason: "another wallet holds the close authority" }]);
    expect(p.close).toHaveLength(23);
    expect(p.batches.map((b) => b.length)).toEqual([20, 3]);
    expect(p.batches[0][0].address).toBe("E22");
    expect(p.lamports).toBe(23 * 1_000_000 + (22 * 23) / 2);
  });
});
