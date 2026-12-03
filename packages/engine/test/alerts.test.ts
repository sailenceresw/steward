import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { reduceRun, type StewardEvent } from "@steward/core";
import { FileEventStore, loadConfig, type Adapters } from "@steward/adapters";
import { activeSubscriptions, dueBriefs, notifyRun, parseStartCode, runAlertMessages, startCode, subscribe, unsubscribe } from "../src/alerts";

delete process.env.ANTHROPIC_API_KEY;

const RUN = "2cc2391a-e2a7-4efc-af46-f852b16e6df1";
const WALLET = "9nXDunV8eNvYSVys7JSBkm2hz9Q79Q3EYeko19srVeMC";
let n = 0;
const ev = (type: StewardEvent["type"], payload: unknown): StewardEvent => ({ id: String(++n), run_id: RUN, type, payload, created_at: `2026-12-01T00:00:${String(n).padStart(2, "0")}.000Z` });

const mandate = { tokenMint: "M", sellFraction: 1, deadlineHours: 24, maxImpactBps: 200, maxParticipationPct: 10, mode: "live" };
const plan = { tranches: [0, 1].map((index) => ({ index, at: "2026-12-01T01:00:00.000Z", sizeTokens: 100, expectedImpactBps: 10, poolAddress: "P" })), targetTokens: 200, plannedTokens: 200, shortfallTokens: 0, deadline: "2026-12-02T00:00:00.000Z" };
const base = [ev("mandate_confirmed", { mandate, wallet: WALLET, ruleText: "r" }), ev("plan_created", { plan, context: { symbol: "SWA<RM>", wallet: WALLET } })];

async function fakeAdapters(sent: Array<{ chat: number; text: string }>) {
  const store = new FileEventStore(await mkdtemp(path.join(os.tmpdir(), "steward-alerts-")));
  const a = {
    config: { ...loadConfig(), telegramBotUsername: "steward_bot" },
    store,
    telegram: { send: async (chat: number, text: string) => void sent.push({ chat, text }) },
  } as unknown as Adapters;
  (globalThis as any).__stewardAdapters = a;
  // A run must exist before a chat can follow it.
  for (const e of base) await store.append({ run_id: RUN, type: e.type, payload: e.payload });
  return a;
}

describe("telegram alerts", () => {
  beforeEach(() => {
    delete (globalThis as any).__stewardAdapters;
  });

  it("round-trips start codes and rejects anything else", () => {
    expect(startCode({ kind: "run", runId: RUN })).toHaveLength(33);
    expect(parseStartCode(startCode({ kind: "run", runId: RUN }))).toEqual({ kind: "run", runId: RUN });
    expect(parseStartCode(startCode({ kind: "wallet", wallet: WALLET }))).toEqual({ kind: "wallet", wallet: WALLET });
    expect(parseStartCode("rnot-a-uuid")).toBeNull();
    expect(parseStartCode("hello")).toBeNull();
  });

  it("writes one message per fill, held-back sale, signature request and finish, and escapes the symbol", () => {
    const before = reduceRun(RUN, base);
    const after = reduceRun(RUN, [
      ...base,
      ev("guard_blocked", { at: "x", trancheIndex: 0, result: { pass: false, guard: "impactCap", reason: "impact 3% > 2%" }, trail: [] }),
      ev("tranche_sent", { at: "x", trancheIndex: 0, status: "awaiting_signature", requestId: "R", transaction: "T", sizeTokens: 100, expectedImpactBps: 10 }),
      ev("fill_recorded", { at: "x", trancheIndex: 0, mode: "live", tokensSold: 100, usdReceived: 99.5, benchmark: { bps: 12, windowSeconds: 120 }, signature: "S" }),
      ev("run_finished", { at: "x", reason: "stopped by user" }),
    ]);
    const msgs = runAlertMessages(before, after, "https://desk.example");
    expect(msgs).toHaveLength(3);
    expect(msgs[0]).toContain("<b>SWA&lt;RM&gt;</b> sale #1 filled (live)");
    expect(msgs[0]).toContain("+12 bps");
    expect(msgs[1]).toContain("held back: impact 3% &gt; 2%");
    expect(msgs[2]).toContain("exit finished (stopped by user)");
    // The fill cleared the pending signature, so no signature request is sent for it.
    expect(msgs.some((m) => m.includes("needs your signature"))).toBe(false);
  });

  it("asks for a signature when a live sale starts waiting", () => {
    const before = reduceRun(RUN, base);
    const after = reduceRun(RUN, [...base, ev("tranche_sent", { at: "x", trancheIndex: 1, status: "awaiting_signature", requestId: "R", transaction: "T", sizeTokens: 100, expectedImpactBps: 10 })]);
    const [m] = runAlertMessages(before, after, "https://desk.example");
    expect(m).toContain("sale #2 passed every check and needs your signature");
    expect(m).toContain("dial.to");
  });

  it("follows runs and wallets until /stop, and alerts only the matching chats", async () => {
    const sent: Array<{ chat: number; text: string }> = [];
    await fakeAdapters(sent);
    await subscribe({ kind: "run", runId: RUN }, 1);
    await subscribe({ kind: "wallet", wallet: WALLET }, 2);
    await subscribe({ kind: "wallet", wallet: "OtherWa11et1111111111111111111111111111111" }, 3);
    await expect(subscribe({ kind: "run", runId: "11111111-1111-1111-1111-111111111111" }, 4)).rejects.toThrow(/does not exist/);
    expect((await activeSubscriptions()).map((s) => s.chatId).sort()).toEqual([1, 2, 3]);

    const before = reduceRun(RUN, base);
    const after = reduceRun(RUN, [...base, ev("fill_recorded", { at: "x", trancheIndex: 0, mode: "paper", tokensSold: 100, usdReceived: 50, benchmark: null })]);
    expect(await notifyRun(before, after, "https://desk.example")).toBe(2);
    expect(sent.map((s) => s.chat).sort()).toEqual([1, 2]);

    await unsubscribe(1);
    expect((await activeSubscriptions()).map((s) => s.chatId).sort()).toEqual([2, 3]);
  });
});

describe("weekly brief schedule", () => {
  const W = WALLET;
  const day = 86_400_000;
  const t0 = Date.parse("2026-12-01T00:00:00.000Z");
  const subs = [
    { wallet: W, chatId: 1, at: "2026-12-01T00:00:00.000Z" },
    { wallet: W, chatId: 2, at: "2026-12-05T00:00:00.000Z" },
  ];

  it("waits about a week from when a chat started watching", () => {
    expect(dueBriefs(subs, [], t0 + 6 * day).size).toBe(0);
    expect(dueBriefs(subs, [], t0 + 7 * day).get(W)).toEqual([1]);
  });

  it("restarts a chat's clock at each brief it was sent, and groups due chats by wallet", () => {
    const sent = [{ run_id: "x", wallet: W, chatId: 1, created_at: "2026-12-08T00:00:00.000Z" }];
    expect(dueBriefs(subs, sent, t0 + 12 * day).get(W)).toEqual([2]);
    expect(dueBriefs(subs, sent, t0 + 15 * day).get(W)).toEqual([1, 2]);
  });
});
