import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ConflictError, FileEventStore } from "../src/store";
import { base58, signatureOfSignedTransaction } from "../src/solana";

describe("file event store", () => {
  it("refuses a second event at the same run position", async () => {
    const store = new FileEventStore(await mkdtemp(path.join(os.tmpdir(), "steward-")));
    await store.append({ run_id: "r", type: "tick", payload: {}, position: 0 });
    // Two writers that read the same state race for position 1. Exactly one wins.
    const results = await Promise.allSettled([
      store.append({ run_id: "r", type: "tick", payload: { by: "a" }, position: 1 }),
      store.append({ run_id: "r", type: "tick", payload: { by: "b" }, position: 1 }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const lost = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(lost.reason).toBeInstanceOf(ConflictError);
    // A refused write does not block later ones, and other runs are independent.
    await store.append({ run_id: "r", type: "tick", payload: {}, position: 2 });
    await store.append({ run_id: "other", type: "tick", payload: {}, position: 1 });
    expect(await store.listRun("r")).toHaveLength(3);
  });
});

describe("event summaries", () => {
  it("returns only the named payload fields, newest first", async () => {
    const store = new FileEventStore(await mkdtemp(path.join(os.tmpdir(), "steward-")));
    await store.append({ run_id: "a", type: "plan_created", payload: { context: { symbol: "AAA", evidence: [1, 2, 3] }, plan: { tranches: [1, 2] } } });
    await store.append({ run_id: "b", type: "plan_created", payload: { context: { symbol: "BBB" } } });
    const rows = await store.listSummaries("plan_created", 10, { symbol: ["context", "symbol"], tranches: ["plan", "tranches"] });
    expect(rows.map((r) => r.run_id)).toEqual(["b", "a"]);
    expect(rows[1]).toMatchObject({ symbol: "AAA", tranches: [1, 2] });
    expect(rows[0].tranches).toBeNull();
    expect(Object.keys(rows[1])).not.toContain("payload");
  });
});

describe("signatures", () => {
  it("encodes base58 with leading zeros", () => {
    expect(base58(Uint8Array.from([0, 0, 1]))).toBe("112");
    expect(base58(Uint8Array.from([255]))).toBe("5Q");
  });
  it("reads the first signature of a signed transaction", () => {
    const bytes = new Uint8Array(1 + 64 + 10);
    bytes[0] = 1;
    bytes[1] = 7;
    const b64 = Buffer.from(bytes).toString("base64");
    expect(signatureOfSignedTransaction(b64)).toBe(base58(bytes.subarray(1, 65)));
    expect(() => signatureOfSignedTransaction(Buffer.from(new Uint8Array(75).fill(0, 1).map((v, i) => (i === 0 ? 1 : 0))).toString("base64"))).toThrow(/not been signed/);
  });
});
