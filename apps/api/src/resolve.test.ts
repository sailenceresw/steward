import { describe, expect, it } from "vitest";
import { createApp } from "./app";
import type { FetchLike } from "./coingecko";
import { readEnv } from "./env";
import { addressFromText, kindFromAccount } from "./resolve";
import { memoryStore } from "./store";

const BONK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const WALLET = "51yZyDSnec4xnUv7XLRVYcDyV4x3wUtzrDcRaYbmQU5j";
const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const TOKEN_2022 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

const mintAccount = (owner: string) => ({ value: { owner, data: { parsed: { type: "mint", info: { decimals: 5 } } } } });

describe("addressFromText", () => {
  it("reads a bare address and a solana: link", () => {
    expect(addressFromText(` ${WALLET} `)).toBe(WALLET);
    expect(addressFromText(`solana:${WALLET}`)).toBe(WALLET);
    expect(addressFromText(`solana:${WALLET}?amount=1&label=Shop`)).toBe(WALLET);
    expect(addressFromText(`SOLANA:${WALLET}`)).toBe(WALLET);
  });

  it("refuses anything else", () => {
    expect(addressFromText("")).toBeNull();
    expect(addressFromText("https://example.com")).toBeNull();
    expect(addressFromText("0x52908400098527886E0F7030069857D2E4169EE7")).toBeNull();
    expect(addressFromText("solana:")).toBeNull();
  });
});

describe("kindFromAccount", () => {
  it("calls a token program mint account a mint, SPL or Token-2022", () => {
    expect(kindFromAccount(mintAccount(TOKEN))).toBe("mint");
    expect(kindFromAccount(mintAccount(TOKEN_2022))).toBe("mint");
  });

  it("calls everything else a wallet", () => {
    expect(kindFromAccount({ value: null })).toBe("wallet");
    expect(kindFromAccount({ value: { owner: "11111111111111111111111111111111", data: ["", "base64"] } })).toBe("wallet");
    expect(kindFromAccount({ value: { owner: TOKEN, data: { parsed: { type: "account" } } } })).toBe("wallet");
    expect(kindFromAccount({ value: { owner: "SomeOtherProgram1111111111111111111111111111", data: { parsed: { type: "mint" } } } })).toBe("wallet");
  });
});

describe("GET /v1/resolve", () => {
  function app(accounts: Record<string, unknown>, rpcStatus = 200) {
    const calls: string[] = [];
    const fetchImpl: FetchLike = async (url, init) => {
      const body = JSON.parse(String(init.body)) as { method: string; params: [string] };
      calls.push(`${url} ${body.method} ${body.params[0]}`);
      if (rpcStatus >= 400) return { status: rpcStatus, body: {} };
      return { status: 200, body: { jsonrpc: "2.0", id: 1, result: accounts[body.params[0]] ?? { value: null } } };
    };
    const handler = createApp({
      env: { ...readEnv({}), apiKey: "test", pollMs: 0, mainnetRpc: "https://mainnet.test", devnetRpc: "https://devnet.test" },
      store: memoryStore(),
      fetch: fetchImpl,
      genesis: async () => ({ holds: false, mints: [] }),
      now: () => Date.parse("2026-12-11T12:00:00.000Z"),
    });
    return { calls, get: (address: string) => handler.handle(new Request(`http://pocket.test/v1/resolve?address=${encodeURIComponent(address)}`)) };
  }

  it("answers mint for a mint and wallet for a wallet, reading mainnet only", async () => {
    const { calls, get } = app({ [BONK]: mintAccount(TOKEN) });
    expect(await (await get(BONK)).json()).toEqual({ address: BONK, kind: "mint" });
    expect(await (await get(`solana:${WALLET}?amount=1`)).json()).toEqual({ address: WALLET, kind: "wallet" });
    expect(calls).toEqual([`https://mainnet.test getAccountInfo ${BONK}`, `https://mainnet.test getAccountInfo ${WALLET}`]);
  });

  it("answers 400 for text that is not an address, without calling the chain", async () => {
    const { calls, get } = app({});
    const res = await get("hello");
    expect(res.status).toBe(400);
    expect(calls).toEqual([]);
  });

  it("answers 502 when the RPC read fails, rather than guessing", async () => {
    const { get } = app({}, 503);
    expect((await get(WALLET)).status).toBe(502);
  });
});
