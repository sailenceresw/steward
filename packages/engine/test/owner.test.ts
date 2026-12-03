import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { reduceRun } from "@steward/core";
import { assertRunOwner } from "../src/plan";

const runWith = (ownerTokenHash?: string) =>
  reduceRun("r", [{ id: "1", run_id: "r", type: "mandate_confirmed", payload: { mandate: {}, wallet: "W", ownerTokenHash }, created_at: "2026-12-01T00:00:00.000Z" }]);

describe("run owner token", () => {
  const token = "secret-token";
  const hash = createHash("sha256").update(token).digest("hex");

  it("accepts the token whose hash is stored with the run", () => {
    expect(() => assertRunOwner(runWith(hash), token)).not.toThrow();
  });
  it("refuses a missing or wrong token", () => {
    expect(() => assertRunOwner(runWith(hash), null)).toThrow(/Only the browser/);
    expect(() => assertRunOwner(runWith(hash), "guess")).toThrow(/Only the browser/);
  });
  it("leaves runs from before tokens open", () => {
    expect(() => assertRunOwner(runWith(undefined), null)).not.toThrow();
  });
});
