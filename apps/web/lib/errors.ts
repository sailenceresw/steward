/**
 * Turns an upstream HTTP failure ("HTTP 429 from https://api.jup.ag/...: body") into a sentence a
 * person can act on. Other messages are already written for people and pass through unchanged.
 */
export function friendlyError(message: string): { message: string; status: number | null } {
  // Lookups of a stored run, report or group that does not exist are a 404, not a bad request.
  if (/^(Run|Report|Wallet exit) not found\.?$/.test(message)) return { message, status: 404 };
  const m = /^HTTP (\d{3}) from (https?:\/\/[^/\s:]+)/.exec(message);
  if (!m) return { message, status: null };
  const status = Number(m[1]);
  const host = m[2];
  const who = /coingecko/.test(host) ? "Coingecko" : /jup\.ag|jupiter/.test(host) ? "Jupiter" : /stonk/.test(host) ? "StonkFun" : /solana|rpc|helius/.test(host) ? "The Solana RPC" : "A data provider";
  if (status === 404) return { message: `${who} has no data for this token or address.`, status: 404 };
  if (status === 429) return { message: `${who} is rate limiting requests right now. Try again in a minute.`, status: 503 };
  if (status === 401 || status === 403) return { message: `${who} refused the request. The server's API key may be missing or out of quota.`, status: 503 };
  if (status >= 500) return { message: `${who} had an error (${status}). Try again in a minute.`, status: 503 };
  return { message: `${who} could not answer this request (${status}).`, status: 502 };
}
