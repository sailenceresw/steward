import { describe, expect, it } from "vitest";
import { checkLimit, DAILY_BUDGET, MemoryRateStore, refusalMessage } from "../src/ratelimit";

const MIN = 60_000;

describe("memory rate store", () => {
  it("allows up to the limit, refuses after, and frees a slot when the oldest hit expires", async () => {
    let t = 0;
    const store = new MemoryRateStore(() => t);
    expect((await store.hit("k", 2, MIN)).allowed).toBe(true);
    t = 10_000;
    expect((await store.hit("k", 2, MIN)).allowed).toBe(true);
    t = 20_000;
    const refused = await store.hit("k", 2, MIN);
    expect(refused).toEqual({ allowed: false, retryAfterMs: 40_000, hits: 2 });
    t = 60_001;
    expect((await store.hit("k", 2, MIN)).allowed).toBe(true);
  });

  it("does not count refused requests, so retrying does not extend the wait", async () => {
    let t = 0;
    const store = new MemoryRateStore(() => t);
    await store.hit("k", 1, MIN);
    for (t = 1000; t < 50_000; t += 1000) expect((await store.hit("k", 1, MIN)).allowed).toBe(false);
    t = 60_000;
    expect((await store.hit("k", 1, MIN)).allowed).toBe(true);
  });
});

describe("checkLimit", () => {
  it("refuses a caller over their own limit without spending the shared daily budget", async () => {
    const store = new MemoryRateStore(() => 0);
    const budget = { report: 3 };
    const c = { caller: "1.1.1.1", bucket: "report", max: 1, windowMs: MIN };
    expect(await checkLimit(store, c, budget)).toEqual({ allowed: true });
    const out = await checkLimit(store, c, budget);
    expect(out).toMatchObject({ allowed: false, scope: "caller" });
    // Two other callers still fit in the daily budget of three.
    expect((await checkLimit(store, { ...c, caller: "2.2.2.2" }, budget)).allowed).toBe(true);
    expect((await checkLimit(store, { ...c, caller: "3.3.3.3" }, budget)).allowed).toBe(true);
    expect(await checkLimit(store, { ...c, caller: "4.4.4.4" }, budget)).toMatchObject({ allowed: false, scope: "daily" });
  });

  it("leaves buckets without a budget to the per-caller limit only", async () => {
    const store = new MemoryRateStore(() => 0);
    for (let i = 0; i < 50; i++) expect((await checkLimit(store, { caller: `ip${i}`, bucket: "blink", max: 1, windowMs: MIN }, {})).allowed).toBe(true);
  });

  it("budgets every route that spends paid quota", () => {
    for (const b of ["report", "backtest", "execution", "wallet-exit", "mcp-heavy", "analyze", "narrate", "intent"]) expect(DAILY_BUDGET[b]).toBeGreaterThan(0);
  });
});

describe("refusal messages", () => {
  it("tells a caller how long to wait and says what still works when the day's budget is gone", () => {
    expect(refusalMessage({ allowed: false, scope: "caller", retryAfterMs: 4_200 })).toBe("Too many requests. Try again in 5 seconds.");
    const daily = refusalMessage({ allowed: false, scope: "daily", retryAfterMs: 5 * 3600_000 });
    expect(daily).toContain("Stored reports, runs and results still work");
    expect(daily).toContain("about 5 hours");
  });
});
