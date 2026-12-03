import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { getVercelOidcToken } from "@vercel/oidc";
import type { z } from "zod";
import { loadConfig } from "@steward/adapters";

/** Vercel AI Gateway speaks the Anthropic Messages API at this base URL. */
export const GATEWAY_URL = "https://ai-gateway.vercel.sh";

let client: Anthropic | null | undefined;

/**
 * The model client, or null when nothing is configured and callers use their rule-based fallback.
 * With an Anthropic key it talks to Anthropic directly. Without one it goes through Vercel AI
 * Gateway, using AI_GATEWAY_API_KEY or, on a Vercel deployment, the project's OIDC token, so a
 * deployment needs no AI key at all.
 */
export function getClaude(): Anthropic | null {
  if (client !== undefined) return client;
  const cfg = loadConfig();
  switch (cfg.ai?.route) {
    case "anthropic":
      client = new Anthropic();
      break;
    case "gateway-key":
      client = new Anthropic({ apiKey: null, authToken: cfg.aiGatewayApiKey, baseURL: GATEWAY_URL });
      break;
    case "gateway-oidc":
      // OIDC tokens expire, so each request fetches the current one for the invocation.
      client = new Anthropic({ apiKey: null, authToken: "oidc", baseURL: GATEWAY_URL, fetch: withOidc });
      break;
    default:
      client = null;
  }
  return client;
}

async function withOidc(url: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const headers = new Headers(init?.headers);
  headers.set("authorization", `Bearer ${await getVercelOidcToken()}`);
  headers.delete("x-api-key");
  return fetch(url, { ...init, headers });
}

/** True when calls go straight to Anthropic, where beta features such as server-side fallbacks exist. */
export function direct(): boolean {
  return loadConfig().ai?.route === "anthropic";
}

export function modelId(): string {
  return loadConfig().ai?.model ?? loadConfig().model;
}

/** Server-side refusal fallback for models that support it. */
export const FALLBACK_BETA = "server-side-fallback-2026-07-01";

export type Effort = "low" | "medium" | "high";

/**
 * One structured-output call. Returns the parsed object, or throws with a reason
 * the caller logs before falling back to the last valid state.
 */
export async function structured<S extends z.ZodType>(
  schema: S,
  args: { system: string; user: string; effort?: Effort; maxTokens?: number },
): Promise<z.infer<S>> {
  const c = getClaude();
  if (!c) throw new Error("no Anthropic credentials");
  const res = await c.beta.messages.parse({
    model: modelId(),
    max_tokens: args.maxTokens ?? 16000,
    // Server-side fallbacks are an Anthropic beta; the gateway routes and retries on its own.
    ...(direct() ? { betas: [FALLBACK_BETA], fallbacks: "default" as const } : {}),
    system: args.system,
    messages: [{ role: "user", content: args.user }],
    output_config: { format: betaZodOutputFormat(schema), effort: args.effort ?? "low" },
  });
  if (res.stop_reason === "refusal") throw new Error("model declined the request");
  if (res.stop_reason === "max_tokens") throw new Error("model output was cut off");
  if (!res.parsed_output) throw new Error("model output did not match the schema");
  return res.parsed_output as z.infer<S>;
}

export function describeError(err: unknown): string {
  if (err instanceof Anthropic.RateLimitError) return "rate limited by the Anthropic API";
  if (err instanceof Anthropic.AuthenticationError) return direct() ? "Anthropic API key was rejected" : "AI Gateway rejected the credentials (key or Vercel OIDC token)";
  if (err instanceof Anthropic.BadRequestError) return `bad request: ${err.message}`;
  if (err instanceof Anthropic.APIError) return `Anthropic API error ${err.status}: ${err.message}`;
  return err instanceof Error ? err.message : String(err);
}
