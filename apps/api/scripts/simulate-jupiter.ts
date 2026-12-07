/**
 * Build real Jupiter Swap API v2 transactions and simulate them on mainnet.
 * Nothing is signed and nothing is sent. The taker is a public token holder
 * returned by getTokenLargestAccounts. sigVerify is off, so no private key is used.
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

const RPC = process.env.MAINNET_RPC_URL?.trim() || "https://api.mainnet-beta.solana.com";
const ORDER = process.env.JUPITER_ORDER_URL?.trim() || "https://api.jup.ag/swap/v2/order";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

const TOKENS = [
  {
    symbol: "BONK",
    mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
    decimals: 5,
    // Public holder listed by deeptally on 7 Dec 2026. Used only as the unsigned taker.
    taker: "51yZyDSnec4xnUv7XLRVYcDyV4x3wUtzrDcRaYbmQU5j",
  },
];

type SimResult = {
  symbol: string;
  mint: string;
  taker: string;
  holderBalance: string;
  amountRaw: string;
  tokens: number;
  outUsd: number | null;
  router: string | null;
  requestId: string | null;
  txBytes: number;
  simulation: { ok: boolean; err: unknown; units: number | null; logsTail: string[] };
};

async function rpc(method: string, params: unknown[]): Promise<any> {
  const res = await fetch(RPC, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const json = (await res.json()) as { result?: any; error?: { message?: string } };
  if (json.error) throw new Error(`${method}: ${json.error.message ?? JSON.stringify(json.error)}`);
  return json.result;
}

function sleep(ms: number) {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
}

async function holderBalance(owner: string, mint: string): Promise<bigint> {
  const result = await rpc("getTokenAccountsByOwner", [owner, { mint }, { encoding: "jsonParsed" }]);
  const accounts: any[] = result?.value ?? [];
  let total = 0n;
  for (const account of accounts) {
    const amount = account?.account?.data?.parsed?.info?.tokenAmount?.amount;
    if (typeof amount === "string") total += BigInt(amount);
  }
  if (total <= 0n) throw new Error(`No ${mint} balance for ${owner}`);
  return total;
}

async function quoteUsdPerToken(mint: string, decimals: number): Promise<number> {
  const one = 10n ** BigInt(decimals);
  const url = new URL(ORDER);
  url.searchParams.set("inputMint", mint);
  url.searchParams.set("outputMint", USDC);
  url.searchParams.set("amount", one.toString());
  const res = await fetch(url);
  if (!res.ok) throw new Error(`quote ${res.status} ${await res.text()}`);
  const body = (await res.json()) as { outAmount?: string };
  return Number(body.outAmount ?? "0") / 1_000_000;
}

async function main() {
  const results: SimResult[] = [];
  for (const token of TOKENS) {
    const balance = await holderBalance(token.taker, token.mint);
    const who = { owner: token.taker, amount: balance };
    await sleep(2200);
    const price = await quoteUsdPerToken(token.mint, token.decimals);
    await sleep(2200);
    const targetTokens = price > 0 ? 200 / price : 0;
    const targetRaw = BigInt(Math.max(1, Math.floor(targetTokens * 10 ** token.decimals)));
    const cap = who.amount / 50n;
    const amountRaw = targetRaw < cap ? targetRaw : cap > 0n ? cap : targetRaw;
    const url = new URL(ORDER);
    url.searchParams.set("inputMint", token.mint);
    url.searchParams.set("outputMint", USDC);
    url.searchParams.set("amount", amountRaw.toString());
    url.searchParams.set("taker", who.owner);
    url.searchParams.set("slippageBps", "50");
    const ordered = await fetch(url);
    const body = (await ordered.json()) as {
      transaction?: string;
      outAmount?: string;
      router?: string;
      requestId?: string;
      errorMessage?: string;
    };
    if (!ordered.ok || !body.transaction) {
      results.push({
        symbol: token.symbol,
        mint: token.mint,
        taker: who.owner,
        holderBalance: who.amount.toString(),
        amountRaw: amountRaw.toString(),
        tokens: Number(amountRaw) / 10 ** token.decimals,
        outUsd: null,
        router: body.router ?? null,
        requestId: body.requestId ?? null,
        txBytes: 0,
        simulation: { ok: false, err: body.errorMessage ?? `order ${ordered.status}`, units: null, logsTail: [] },
      });
      await sleep(2200);
      continue;
    }
    const txBytes = Buffer.from(body.transaction, "base64").length;
    const simulated = await rpc("simulateTransaction", [
      body.transaction,
      { encoding: "base64", sigVerify: false, replaceRecentBlockhash: true, commitment: "processed" },
    ]);
    const value = simulated?.value ?? {};
    const logs: string[] = value.logs ?? [];
    results.push({
      symbol: token.symbol,
      mint: token.mint,
      taker: who.owner,
      holderBalance: who.amount.toString(),
      amountRaw: amountRaw.toString(),
      tokens: Number(amountRaw) / 10 ** token.decimals,
      outUsd: Number(body.outAmount ?? "0") / 1_000_000,
      router: body.router ?? null,
      requestId: body.requestId ?? null,
      txBytes,
      simulation: {
        ok: value.err == null,
        err: value.err ?? null,
        units: value.unitsConsumed ?? null,
        logsTail: logs.slice(-8),
      },
    });
    await sleep(2200);
  }
  const out = resolve(process.cwd(), "data/jupiter-simulation.json");
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify({ rpc: RPC, order: ORDER, at: new Date().toISOString(), results }, null, 2));
  console.log(JSON.stringify(results, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
