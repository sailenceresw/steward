import { ACTION_HEADERS } from "@/lib/actions";

/** Tells Blink clients that shared run and cleanup page links are Solana Actions. */
export function GET() {
  return Response.json({ rules: [{ pathPattern: "/run/*", apiPath: "/api/actions/run/*" }, { pathPattern: "/cleanup/*", apiPath: "/api/actions/cleanup/*" }] }, { headers: ACTION_HEADERS });
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: ACTION_HEADERS });
}
