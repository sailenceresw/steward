import { afterEach, describe, expect, it, vi } from "vitest";
import { SolanaRpc } from "../src/solana";

afterEach(() => vi.unstubAllGlobals());

/** Answers JSON-RPC calls by method name and counts them. */
function stubRpc(byMethod: Record<string, unknown>) {
  const seen: string[] = [];
  vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
    const { method, id } = JSON.parse(String(init?.body));
    seen.push(method);
    return new Response(JSON.stringify({ jsonrpc: "2.0", id, result: byMethod[method] }));
  });
  return seen;
}

const mintAccount = (state: unknown) => ({
  value: { data: { parsed: { info: { decimals: 6, extensions: [{ extension: "transferFeeConfig", state }] } } } },
});

describe("Token-2022 transfer fee from chain", () => {
  it("uses the newer fee once its epoch arrives, with the cap in whole tokens", async () => {
    const seen = stubRpc({
      getEpochInfo: { epoch: 900 },
      getAccountInfo: mintAccount({
        olderTransferFee: { epoch: "800", maximumFee: "5000000", transferFeeBasisPoints: 100 },
        newerTransferFee: { epoch: "850", maximumFee: "18446744073709551615", transferFeeBasisPoints: 300 },
      }),
    });
    const rpc = new SolanaRpc("https://rpc.test");
    const fee = await rpc.transferFee("Mint");
    expect(fee?.value.bps).toBe(300);
    expect(fee?.value.maxFeeTokens).toBeGreaterThan(1e12);
    expect(fee?.source.endpoint).toBe("getAccountInfo");
    // A second read comes from the cache.
    await rpc.transferFee("Mint");
    expect(seen.filter((m) => m === "getAccountInfo")).toHaveLength(1);
  });

  it("keeps the older fee before the newer one's epoch", async () => {
    stubRpc({
      getEpochInfo: { epoch: 820 },
      getAccountInfo: mintAccount({
        olderTransferFee: { epoch: "800", maximumFee: "5000000", transferFeeBasisPoints: 100 },
        newerTransferFee: { epoch: "850", maximumFee: "5000000", transferFeeBasisPoints: 300 },
      }),
    });
    const fee = await new SolanaRpc("https://rpc.test").transferFee("Mint");
    expect(fee?.value).toEqual({ bps: 100, maxFeeTokens: 5 });
  });

  it("returns null for a classic mint and for a zero fee", async () => {
    stubRpc({ getAccountInfo: { value: { data: { parsed: { info: { decimals: 6 } } } } } });
    expect(await new SolanaRpc("https://rpc.test").transferFee("Classic")).toBeNull();
    stubRpc({
      getEpochInfo: { epoch: 1 },
      getAccountInfo: mintAccount({ olderTransferFee: { epoch: "0", maximumFee: "0", transferFeeBasisPoints: 0 }, newerTransferFee: { epoch: "0", maximumFee: "0", transferFeeBasisPoints: 0 } }),
    });
    expect(await new SolanaRpc("https://rpc.test").transferFee("Zero")).toBeNull();
  });
});
