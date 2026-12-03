import { afterEach, describe, expect, it, vi } from "vitest";
import { isOnBondingCurve, parseStonkToken, StonkFunClient } from "../src/stonkfun";

afterEach(() => vi.unstubAllGlobals());

// Shape of a row from GET /api/public/v1/tokens, as served on 3 December 2026.
const ZCAT = {
  mint: "HcRLc9VDgjLeK154xDawfb1dmVJ98DoSqcwTHGqiDeJR",
  pool: "Pool111",
  name: "Anonymous Cat",
  symbol: "ZCAT",
  quote: { mint: "ZecMint", symbol: "ZEC", name: "Zcash", logoUrl: "", category: "custom", categoryLabel: "Custom" },
  creator: "Creator111",
  launchpad: "raydium",
  mode: "reward",
  feeModel: "holder-rewards",
  quoteOnlyFees: true,
  transferFee: { bps: 300 },
  flywheel: { active: true },
  market: { priceUsd: 0.0212, marketCapUsd: 20_400_000, fdvUsd: 20_400_000, volume24hUsd: 1_170_000, priceChange24h: 1.39, peakMarketCapUsd: 172_600_000 },
  status: "graduated",
  graduationProgress: 100,
  graduatedAt: "2026-08-30T12:00:00.000Z",
  createdAt: "2026-08-30T10:00:00.000Z",
};

function stub(replies: Array<{ status?: number; body: unknown }>) {
  const urls: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    urls.push(url);
    const r = replies.shift()!;
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200 });
  });
  return urls;
}

describe("StonkFun token rows", () => {
  it("reads stage, quote pair, fee model, tax and market caps", () => {
    const t = parseStonkToken(ZCAT)!;
    expect(t).toMatchObject({ symbol: "ZCAT", status: "graduated", priceUsd: 0.0212, transferFeeBps: 300, feeModel: "holder-rewards", marketCapUsd: 20_400_000, peakMarketCapUsd: 172_600_000 });
    expect(t.quote).toEqual({ mint: "ZecMint", symbol: "ZEC", category: "custom" });
    expect(isOnBondingCurve(t)).toBe(false);
  });

  it("treats new and about-to-graduate tokens as still on the curve, and tolerates missing fields", () => {
    const t = parseStonkToken({ mint: "M", status: "aboutToGraduate" })!;
    expect(isOnBondingCurve(t)).toBe(true);
    expect(t.transferFeeBps).toBeNull();
    expect(t.quote).toBeNull();
    expect(parseStonkToken({})).toBeNull();
  });
});

describe("StonkFun client", () => {
  it("returns a sourced launch record and caches it", async () => {
    const urls = stub([{ body: { data: { token: ZCAT }, meta: {} } }]);
    const sf = new StonkFunClient("https://sf.test/api/public/v1");
    const r = await sf.token(ZCAT.mint);
    await sf.token(ZCAT.mint);
    expect(r?.value.transferFeeBps).toBe(300);
    expect(r?.source.provider).toBe("stonkfun");
    expect(r?.source.endpoint).toBe(`/api/public/v1/tokens/${ZCAT.mint}`);
    expect(urls).toHaveLength(1);
  });

  it("returns null for a token StonkFun did not launch", async () => {
    stub([{ status: 404, body: { error: { code: "not_found", message: "no such token" } } }]);
    expect(await new StonkFunClient("https://sf.test").token("Other")).toBeNull();
  });

  it("pages the token list newest first", async () => {
    const urls = stub([{ body: { data: { tokens: [ZCAT, { nope: 1 }], pagination: { page: 2, pageSize: 100, total: 5384, totalPages: 54 }, network: "mainnet-beta" }, meta: {} } }]);
    const r = await new StonkFunClient("https://sf.test").tokens({ status: "graduated", page: 2 });
    expect(r.value.items.map((t) => t.symbol)).toEqual(["ZCAT"]);
    expect(r.value).toMatchObject({ page: 2, totalPages: 54, total: 5384 });
    expect(urls[0]).toContain("status=graduated");
    expect(urls[0]).toContain("sort=newest");
  });
});
