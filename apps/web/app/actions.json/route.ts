import { ACTION_HEADERS } from "@/lib/actions";

/** Tells Blink clients that a shared run page link is a Solana Action. */
export function GET() {
  return Response.json({ rules: [{ pathPattern: "/run/*", apiPath: "/api/actions/run/*" }] }, { headers: ACTION_HEADERS });
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: ACTION_HEADERS });
}
