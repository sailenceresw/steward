import { afterEach, describe, expect, it, vi } from "vitest";
import { SolanaRpc, TOKEN_2022, TOKEN_PROGRAM } from "../src/solana";

afterEach(() => vi.unstubAllGlobals());

const W = "9nXDunV8eNvYSVys7JSBkm2hz9Q79Q3EYeko19srVeMC";

// Shapes copied from a real getTokenAccountsByOwner reply (jsonParsed), trimmed.
const classic = {
  value: [
    { pubkey: "Px2h", account: { lamports: 1488440, owner: TOKEN_PROGRAM, data: { parsed: { info: { isNative: false, mint: "PEAQ", owner: W, state: "initialized", tokenAmount: { amount: "0", decimals: 9 } } } } } },
  ],
};
const t22 = {
  value: [
    {
      pubkey: "2C8N",
      account: {
        lamports: 1513840,
        owner: TOKEN_2022,
        data: { parsed: { info: { extensions: [{ extension: "immutableOwner" }, { extension: "transferFeeAmount", state: { withheldAmount: 42 } }], isNative: false, mint: "98kf", owner: W, state: "initialized", tokenAmount: { amount: "0", decimals: 6 } } } },
      },
    },
  ],
};

describe("token accounts from chain", () => {
  it("reads both token programs with the real RPC method and keeps lamports, close authority and withheld fees", async () => {
    const seen: Array<{ method: string; program: string }> = [];
    vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
      const { method, id, params } = JSON.parse(String(init?.body));
      seen.push({ method, program: params[1].programId });
      return new Response(JSON.stringify({ jsonrpc: "2.0", id, result: params[1].programId === TOKEN_PROGRAM ? classic : t22 }));
    });
    const r = await new SolanaRpc("https://rpc.test").tokenAccounts(W);
    expect(seen).toEqual([
      { method: "getTokenAccountsByOwner", program: TOKEN_PROGRAM },
      { method: "getTokenAccountsByOwner", program: TOKEN_2022 },
    ]);
    expect(r.value).toEqual([
      { address: "Px2h", programId: TOKEN_PROGRAM, mint: "PEAQ", owner: W, amountRaw: "0", lamports: 1488440, closeAuthority: null, isNative: false, withheldRaw: null, confidential: false },
      { address: "2C8N", programId: TOKEN_2022, mint: "98kf", owner: W, amountRaw: "0", lamports: 1513840, closeAuthority: null, isNative: false, withheldRaw: "42", confidential: false },
    ]);
    expect(r.source.endpoint).toBe("getTokenAccountsByOwner");
  });
});
