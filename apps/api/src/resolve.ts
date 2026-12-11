// Wallet or mint: the phone's Scan screen and wallet lookup send whatever a QR held. The server
// decides what it is, because only the chain knows: a token mint account is a mint, and anything
// else, an address with no account included, is a wallet.
import type { FetchLike } from "./coingecko";

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const TOKEN_PROGRAMS = new Set(["TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"]);

export type AddressKind = "wallet" | "mint";

/** The address in a scan: a bare address, or a `solana:<address>` link as most wallet Receive QRs hold. Null for anything else. */
export function addressFromText(raw: string): string | null {
  let text = raw.trim();
  if (/^solana:/i.test(text)) text = text.slice("solana:".length).split(/[?#/]/)[0] ?? "";
  return BASE58.test(text) ? text : null;
}

/** A jsonParsed `getAccountInfo` result owned by a token program with type "mint" is a mint. Everything else is a wallet. */
export function kindFromAccount(account: unknown): AddressKind {
  const value = (account as { value?: { owner?: string; data?: { parsed?: { type?: string } } } } | null)?.value;
  if (value && TOKEN_PROGRAMS.has(value.owner ?? "") && value.data?.parsed?.type === "mint") return "mint";
  return "wallet";
}

export async function resolveAddress(fetchImpl: FetchLike, rpcUrl: string, address: string): Promise<AddressKind> {
  const res = await fetchImpl(rpcUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getAccountInfo", params: [address, { encoding: "jsonParsed" }] }),
  });
  const body = res.body as { error?: { message?: string }; result?: unknown } | null;
  if (res.status >= 400 || !body || body.error || !("result" in body)) throw Object.assign(new Error("Could not read that address from Solana. Try again."), { status: 502 });
  return kindFromAccount(body.result);
}
