import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";
import { loadConfig } from "@steward/adapters";

let client: Anthropic | null | undefined;

/** Null when no Anthropic credentials are configured; callers then use their deterministic fallback. */
export function getClaude(): Anthropic | null {
  if (client !== undefined) return client;
  client = loadConfig().anthropicApiKey ? new Anthropic() : null;
  return client;
}

export function modelId(): string {
  return loadConfig().model;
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
    betas: [FALLBACK_BETA],
    fallbacks: "default",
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
  if (err instanceof Anthropic.AuthenticationError) return "Anthropic API key was rejected";
  if (err instanceof Anthropic.BadRequestError) return `bad request: ${err.message}`;
  if (err instanceof Anthropic.APIError) return `Anthropic API error ${err.status}: ${err.message}`;
  return err instanceof Error ? err.message : String(err);
}
