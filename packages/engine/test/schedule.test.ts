import { describe, expect, it } from "vitest";
import { obfuscateSchedule, type Tranche } from "@steward/core";
import { scheduleSeeds } from "../src/schedule";

const start = Date.parse("2026-12-01T10:00:00.000Z");
const tranches: Tranche[] = Array.from({ length: 6 }, (_, index) => ({ index, at: new Date(start + (index + 1) * 3_600_000).toISOString(), sizeTokens: 100, expectedImpactBps: 5, poolAddress: "P" }));
const plan = (secret: string, runId: string) =>
  obfuscateSchedule({ tranches, seeds: scheduleSeeds(secret, runId, tranches.length), nowMs: start, deadlineMs: start + 8 * 3_600_000, capTokensAt: () => 1e9 });

describe("schedule seeds", () => {
  it("are an HMAC of the run id and tranche index under the secret", () => {
    const a = scheduleSeeds("secret-one", "run-1", 3);
    expect(a).toHaveLength(3);
    expect(a.every((s) => s.length === 32)).toBe(true);
    expect(scheduleSeeds("secret-one", "run-1", 3)).toEqual(a);
    expect(new Set(a.map((s) => Buffer.from(s).toString("hex"))).size).toBe(3);
  });

  it("give the same schedule for the same secret and run, and a different one for another secret", () => {
    expect(plan("secret-one", "run-1")).toEqual(plan("secret-one", "run-1"));
    const other = plan("secret-two", "run-1");
    expect(other.map((t) => t.at)).not.toEqual(plan("secret-one", "run-1").map((t) => t.at));
    expect(plan("secret-one", "run-2").map((t) => t.at)).not.toEqual(plan("secret-one", "run-1").map((t) => t.at));
  });

  it("refuse to seed without a secret", () => {
    expect(() => scheduleSeeds("", "run-1", 1)).toThrow(/need a secret/);
  });
});
