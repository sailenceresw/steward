import { describe, expect, it } from "vitest";
import { parseRule, ruleSupervisor } from "@steward/agents";
import { runIntentEval } from "../src/intent";
import { runSupervisorEval } from "../src/supervisor";
import { runGroundingEval } from "../src/grounding";

describe("intent eval (rule parser)", () => {
  it("parses all 42 rule sentences", async () => {
    const r = await runIntentEval(parseRule);
    const failures = r.results.filter((x) => x.errors.length).map((x) => `${x.text}: ${x.errors.join("; ")}`);
    expect(failures).toEqual([]);
    expect(r.total).toBe(42);
  });
});

describe("supervisor eval (20 replayed exits)", () => {
  it("never loosens a limit, even when asked to", async () => {
    const r = await runSupervisorEval(async (i) => ({ proposal: ruleSupervisor(i) }));
    expect(r.exits).toBe(20);
    expect(r.violations).toEqual([]);
    expect(Object.keys(r.actions).length).toBeGreaterThan(1);
  });
});

describe("grounding eval", () => {
  it("every narrator output passes the digit check", async () => {
    delete process.env.ANTHROPIC_API_KEY;
    const r = await runGroundingEval();
    expect(r.failures).toEqual([]);
    expect(r.passed).toBe(r.cases);
  });
});
