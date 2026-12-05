import { NextResponse } from "next/server";
import { ApiError } from "./api";
import { friendlyError } from "./errors";

/** Solana mainnet, as the Actions spec names it. */
const MAINNET = "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp";

/** Headers every Solana Action response carries, so any Blink client can call it from any origin. */
export const ACTION_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,PUT,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Accept-Action-Version, X-Accept-Blockchain-Ids",
  "Access-Control-Expose-Headers": "X-Action-Version, X-Blockchain-Ids",
  "X-Action-Version": "2.4",
  "X-Blockchain-Ids": MAINNET,
};

export function actionJson(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: ACTION_HEADERS });
}

export function actionOptions() {
  return new Response(null, { status: 204, headers: ACTION_HEADERS });
}

/** Like handle(), but errors come back in the Actions format: { message }. */
export function handleAction<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (err) {
      const friendly = friendlyError(err instanceof Error ? err.message : String(err));
      const status = err instanceof ApiError ? err.status : (friendly.status ?? 400);
      return actionJson({ message: friendly.message }, status);
    }
  };
}

/** Public origin of this deployment, for absolute icon and link URLs. */
export function originOf(req: Request) {
  const u = new URL(req.url);
  const host = req.headers.get("x-forwarded-host") ?? u.host;
  const proto = req.headers.get("x-forwarded-proto") ?? u.protocol.replace(":", "");
  return `${proto}://${host}`;
}
