import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { FileEventStore, loadConfig, type Adapters } from "@steward/adapters";
import { fixtureReport } from "../../evals/src/grounding";
import { createWalletExit, exitOrder, loadWalletExit, previewWalletExit } from "../src/wallet-exit";
import { assertRunOwner } from "../src/plan";

delete process.env.ANTHROPIC_API_KEY;

async function withReport() {
  const store = new FileEventStore(await mkdtemp(path.join(os.tmpdir(), "steward-wallet-")));
  (globalThis as any).__stewardAdapters = { config: { ...loadConfig(), anthropicApiKey: null, enableLive: false }, store, telegram: null } as unknown as Adapters;
  const report = fixtureReport();
  await store.append({ run_id: report.scanId, type: "report_built", payload: report });
  return report;
}

const LIMITS = { sellFraction: 1, deadlineHours: 72, maxImpactBps: 200, maxParticipationPct: 10 };

describe("whole-wallet exit", () => {
  beforeEach(() => {
    delete (globalThis as any).__stewardAdapters;
  });

  it("puts tokens with leaving holders first, then the slowest exits", () => {
    const r = fixtureReport();
    const order = exitOrder(r.holdings);
    expect(order[0].h.symbol).toBe("THIN");
    expect(order[0].urgent).toBe(true);
    expect(order[0].reason).toBe("top holders are selling");
    const rest = order.slice(1).map((o) => (o.h.values.daysToExit.value as number | null) ?? Infinity);
    expect(rest[0]).toBeGreaterThanOrEqual(rest[1]);
  });

  it("previews every token with the wallet limits and halves the deadline for urgent ones", async () => {
    await withReport();
    const p = await previewWalletExit({ scanId: "fixture", ...LIMITS });
    const urgent = p.rows.find((r) => r.urgent);
    const calm = p.rows.find((r) => !r.urgent);
    expect(urgent?.deadlineHours).toBe(36);
    expect(calm?.deadlineHours).toBe(72);
    expect(p.rows.map((r) => r.rank)).toEqual(p.rows.map((_, i) => i + 1));
    expect(p.totals.tokens).toBe(p.rows.length);
    expect(p.totals.sales).toBe(p.rows.reduce((a, r) => a + r.sales, 0));
    expect(p.rows.length + p.skipped.length).toBe(3);
  });

  it("only plans the tokens asked for", async () => {
    const report = await withReport();
    const p = await previewWalletExit({ scanId: "fixture", mints: [report.holdings[0].mint], ...LIMITS });
    expect(p.rows.length + p.skipped.length).toBe(1);
  });

  it("starts one run per token under one group and one owner token", async () => {
    await withReport();
    const g = await createWalletExit({ scanId: "fixture", ...LIMITS });
    expect(g.runIds.length).toBeGreaterThan(0);
    const state = await loadWalletExit(g.groupId);
    expect(state?.runs.map((r) => r.runId).sort()).toEqual([...g.runIds].sort());
    expect(state?.runs[0].priority?.rank).toBe(1);
    for (const r of state!.runs) {
      expect(r.groupId).toBe(g.groupId);
      expect(r.mandate?.mode).toBe("paper");
      expect(() => assertRunOwner(r, g.ownerToken)).not.toThrow();
      expect(() => assertRunOwner(r, "wrong")).toThrow();
    }
    expect(await loadWalletExit("00000000-0000-0000-0000-000000000000")).toBeNull();
  });
});
