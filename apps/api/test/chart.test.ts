import { describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import type { FetchLike } from "../src/coingecko";
import { readEnv } from "../src/env";
import { memoryStore } from "../src/store";

const MINT = "So11111111111111111111111111111111111111112";
const POOL = "Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE";
const NOW = Date.parse("2026-12-13T12:00:00.000Z");

function live() {
  const urls: string[] = [];
  let at = NOW;
  const fetch: FetchLike = async (url) => {
    urls.push(url);
    const body = url.includes("/ohlcv/")
      ? { data: { attributes: { ohlcv_list: [[200, 2, 3, 1, 2.5, 10], [100, 1, 2, 1, 2, 5]] } } }
      : { data: [{ attributes: { address: POOL, base_token_price_usd: "2", reserve_in_usd: "1000" }, relationships: { base_token: { data: { id: `solana_${MINT}` } } } }] };
    return { status: 200, body };
  };
  const app = createApp({ env: { ...readEnv({}), apiKey: "key", pollMs: 0 }, store: memoryStore(), fetch, now: () => at });
  const get = (query: string, mint = MINT) => app.handle(new Request(`http://pocket.test/v1/tokens/${mint}/chart${query}`));
  return { get, urls, later: (ms: number) => (at += ms) };
}

describe("price chart candles", () => {
  it("reads the main pool and returns candles oldest first", async () => {
    const { get, urls } = live();
    const res = await get("?range=1H");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ source: "coingecko", range: "1H", pool: POOL });
    expect(body.candles.map((c: number[]) => c[0])).toEqual([100, 200]);
    expect(urls[1]).toContain(`/pools/${POOL}/ohlcv/minute?aggregate=1&limit=60`);
  });

  it("reads candles again after a minute but keeps the pool", async () => {
    const { get, urls, later } = live();
    await get("?range=24H");
    await get("?range=24H");
    expect(urls).toHaveLength(2);
    later(61_000);
    await get("?range=24H");
    expect(urls).toHaveLength(3);
    expect(urls[2]).toContain("/ohlcv/minute?aggregate=15");
  });

  it("refuses an unknown range or a bad mint", async () => {
    const { get, urls } = live();
    expect((await get("?range=2Y")).status).toBe(400);
    expect((await get("", "nope")).status).toBe(400);
    expect(urls).toHaveLength(0);
  });
});
