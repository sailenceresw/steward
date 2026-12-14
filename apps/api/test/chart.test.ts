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
    const res = await get("?interval=1m");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ source: "coingecko", interval: "1m", pool: POOL });
    expect(body.candles.map((c: number[]) => c[0])).toEqual([100, 200]);
    expect(urls[1]).toContain(`/pools/${POOL}/ohlcv/minute?aggregate=1&limit=61`);
  });

  it("reads candles again after a minute but keeps the pool", async () => {
    const { get, urls, later } = live();
    await get("?interval=15m");
    await get("?interval=15m");
    expect(urls).toHaveLength(2);
    later(61_000);
    await get("?interval=15m");
    expect(urls).toHaveLength(3);
    expect(urls[2]).toContain("/ohlcv/minute?aggregate=15");
  });

  it("builds sizes CoinGecko does not have from smaller ones", async () => {
    const { get, urls } = live();
    const body = await (await get("?interval=10m")).json();
    expect(urls[1]).toContain("/ohlcv/minute?aggregate=5&limit=122");
    expect(body.candles).toEqual([[0, 1, 3, 1, 2.5, 15]]);
  });

  it("reads older pages of daily candles to build months", async () => {
    const day = 86_400;
    const newest = Date.parse("2026-12-13T00:00:00Z") / 1000;
    const urls: string[] = [];
    const fetch: FetchLike = async (url) => {
      urls.push(url);
      if (!url.includes("/ohlcv/")) {
        return { status: 200, body: { data: [{ attributes: { address: POOL, base_token_price_usd: "2", reserve_in_usd: "1000" }, relationships: { base_token: { data: { id: `solana_${MINT}` } } } }] } };
      }
      // A full first page, then a short one where the pool's history begins.
      const before = Number(new URL(url).searchParams.get("before_timestamp") ?? newest);
      const count = url.includes("before_timestamp") ? 20 : 180;
      const last = Math.floor(before / day) * day;
      return { status: 200, body: { data: { attributes: { ohlcv_list: Array.from({ length: count }, (_, i) => [last - i * day, 1, 2, 1, 1, 10]) } } } };
    };
    const app = createApp({ env: { ...readEnv({}), apiKey: "key", pollMs: 0 }, store: memoryStore(), fetch, now: () => NOW });
    const body = await (await app.handle(new Request(`http://pocket.test/v1/tokens/${MINT}/chart?interval=1M`))).json();
    expect(urls.filter((u) => u.includes("/ohlcv/day"))).toHaveLength(2);
    expect(body.candles.reduce((sum: number, c: number[]) => sum + c[5]!, 0)).toBe(2000);
    expect(body.candles.map((c: number[]) => new Date(c[0]! * 1000).getUTCDate()).every((d: number) => d === 1)).toBe(true);
  });

  it("refuses an unknown interval or a bad mint", async () => {
    const { get, urls } = live();
    expect((await get("?interval=3m")).status).toBe(400);
    expect((await get("", "nope")).status).toBe(400);
    expect(urls).toHaveLength(0);
  });
});
