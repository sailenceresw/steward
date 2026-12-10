import bs58 from "bs58";
import nacl from "tweetnacl";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import type { FetchLike } from "../src/coingecko";
import { readEnv } from "../src/env";
import { memoryStore } from "../src/store";

const CALM = "CalmMint111111111111111111111111111111111";
const neverFetch: FetchLike = async () => {
  throw new Error("network should not be called");
};

describe("signing a tranche at its planned time", () => {
  it("refuses to check a tranche before its time and checks it once the time comes", async () => {
    let clock = Date.parse("2026-12-10T12:00:00.000Z");
    const store = memoryStore();
    const app = createApp({ env: { ...readEnv({}), apiKey: "", pollMs: 0 }, store, fetch: neverFetch, now: () => clock });
    const post = (path: string, body: unknown) =>
      app.handle(new Request(`http://pocket.test${path}`, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }));
    const wallet = bs58.encode(nacl.sign.keyPair().publicKey);
    const created = await (await post("/v1/runs", { wallet, mint: CALM, rule: "sell all within 6 hours", mode: "judge", cluster: "devnet", holdings: [{ symbol: "CALM", mint: CALM }] })).json();
    const id = created.run.id;
    // Put tranche 1 two hours ahead, as a plan does when the busy hours come later.
    store.update((db) => {
      db.runs.find((r) => r.id === id)!.tranches[0]!.at = "2026-12-10T14:00:00.000Z";
    });

    const early = await post(`/v1/runs/${id}/tranches/0/check`, {});
    expect(early.status).toBe(409);
    expect((await early.json()).error).toBe("Tranche 1 is planned for 2026-12-10 14:00 UTC. It can be signed from then.");
    const unchanged = store.read().runs.find((r) => r.id === id)!.tranches[0]!;
    expect(unchanged.status).toBe("pending");
    expect(unchanged.blockReason).toBeUndefined();

    clock = Date.parse("2026-12-10T14:00:00.000Z");
    const due = await post(`/v1/runs/${id}/tranches/0/check`, {});
    expect(due.status).toBe(200);
    const body = await due.json();
    expect(body.outcome.trail.length).toBeGreaterThan(0);
  });
});
