import bs58 from "bs58";
import nacl from "tweetnacl";
import { describe, expect, it } from "vitest";
import { adviceFor } from "../src/advice";
import { createApp } from "../src/app";
import type { FetchLike } from "../src/coingecko";
import { readEnv } from "../src/env";
import { memoryStore, type RunRecord } from "../src/store";

const CALM = "CalmMint111111111111111111111111111111111";
const NOW = Date.parse("2026-12-12T09:10:00.000Z");
const neverFetch: FetchLike = async () => {
  throw new Error("network should not be called");
};

async function armed() {
  const store = memoryStore();
  const app = createApp({ env: { ...readEnv({}), apiKey: "", pollMs: 0 }, store, fetch: neverFetch, now: () => NOW });
  const wallet = bs58.encode(nacl.sign.keyPair().publicKey);
  const body = { wallet, mint: CALM, rule: "sell all within 6 hours", mode: "judge", cluster: "devnet", holdings: [{ symbol: "CALM", mint: CALM }] };
  const res = await app.handle(new Request("http://pocket.test/v1/runs", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }));
  const id = (await res.json()).run.id as string;
  return { app, store, id, run: () => structuredClone(store.read().runs.find((r) => r.id === id)!) as RunRecord };
}

/** The same run with its first sale due now. */
function dueNow(run: RunRecord): RunRecord {
  return { ...run, tranches: run.tranches.map((t, i) => (i === 0 ? { ...t, at: new Date(NOW).toISOString() } : t)) };
}

const calm = { holder: null, priceChange1hPct: 0, priceUsd: 0, volumeH1Usd: 10_000 };

describe("advice for the next sale", () => {
  it("answers for the next pending sale and changes nothing on the run", async () => {
    const { app, id, run } = await armed();
    const before = run();
    const res = await app.handle(new Request(`http://pocket.test/v1/runs/${id}/advice`));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.source).toBe("fixture");
    expect(body.advice.trancheIndex).toBe(0);
    expect(body.advice.by).toBe("rules");
    expect(body.advice.reason.length).toBeGreaterThan(10);
    expect(run()).toEqual(before);
    expect((await app.handle(new Request("http://pocket.test/v1/runs/nope/advice"))).status).toBe(404);
  });

  it("gives the reason that matches the rule, holders first", async () => {
    const run = { ...dueNow((await armed()).run()), volumeAssumed: false, hourlyUsd: new Array<number>(24).fill(10_000) };
    const holder = { shareNowPct: 30, shareThenPct: 34.5, deltaPp: -4.5, sellers: 4, considered: 10, flagged: true };
    expect(adviceFor(run, calm, NOW)).toMatchObject({ action: "continue", cause: "plan" });
    expect(adviceFor(run, { ...calm, holder, priceChange1hPct: -30 }, NOW)).toMatchObject({ action: "pause", cause: "holders" });
    expect(adviceFor(run, { ...calm, holder, priceChange1hPct: -30 }, NOW)!.reason).toContain("4.5 points");
    expect(adviceFor({ ...run, acknowledgedHolder: true }, { ...calm, holder }, NOW)!.cause).toBe("plan");
    expect(adviceFor(run, { ...calm, priceChange1hPct: -12.34 }, NOW)!.reason).toContain("fell 12.3%");
    expect(adviceFor(run, { ...calm, volumeH1Usd: 1200 }, NOW)!.reason).toContain("Only $1,200 traded in the last hour, against about $10,000");
    // A flat guess at the usual volume is not compared.
    expect(adviceFor({ ...run, volumeAssumed: true }, { ...calm, volumeH1Usd: 1200 }, NOW)!.cause).toBe("plan");
  });

  it("says when the share-of-volume check would hold the sale", async () => {
    const run = { ...dueNow((await armed()).run()), volumeAssumed: true };
    run.tranches = [{ ...run.tranches[0]!, sizeTokens: 1000 }];
    const busy = adviceFor(run, { ...calm, priceUsd: 0.9 }, NOW)!;
    expect(busy.cause).toBe("plan");
    const quiet = adviceFor(run, { ...calm, priceUsd: 0.9, volumeH1Usd: 2000 }, NOW)!;
    expect(quiet).toMatchObject({ action: "slow", cause: "thinVolume" });
    expect(quiet.reason).toContain("about $900. Only $2,000 traded in the last hour and your limit is 10% of that");
  });

  it("does not judge a later sale by this hour's volume", async () => {
    const run = { ...(await armed()).run(), volumeAssumed: false, hourlyUsd: new Array<number>(24).fill(10_000) };
    run.tranches = [{ ...run.tranches[0]!, sizeTokens: 1000, at: new Date(NOW + 15 * 3_600_000).toISOString() }];
    const quiet = { ...calm, priceUsd: 0.9, volumeH1Usd: 100 };
    expect(adviceFor(run, quiet, NOW)).toMatchObject({ action: "continue", cause: "plan" });
    expect(adviceFor(run, quiet, NOW)!.reason).toContain("looks again when the sale is due");
    expect(adviceFor(run, quiet, NOW + 15 * 3_600_000)).toMatchObject({ action: "slow", cause: "thinVolume" });
    expect(adviceFor(run, { ...quiet, priceChange1hPct: -20 }, NOW)!.reason).toContain("Look again before you sign");
  });

  it("is null when there is nothing left to sign", async () => {
    const run = (await armed()).run();
    expect(adviceFor({ ...run, killed: true }, calm, NOW)).toBeNull();
    expect(adviceFor({ ...run, tranches: run.tranches.map((t) => ({ ...t, status: "signed" as const })) }, calm, NOW)).toBeNull();
    const blocked = { ...run.tranches[0]!, index: 0, status: "blocked" as const, sizeTokens: 500 };
    const left = { ...run.tranches[0]!, index: 1, status: "pending" as const, sizeTokens: 1000 };
    const behind = adviceFor({ ...run, volumeAssumed: true, tranches: [blocked, left] }, calm, NOW)!;
    expect(behind).toMatchObject({ trancheIndex: 1, action: "speed_up", cause: "behind" });
    expect(behind.reason).toContain("500 tokens");
  });
});
