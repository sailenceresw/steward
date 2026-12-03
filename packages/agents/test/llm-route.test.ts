import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const KEYS = ["ANTHROPIC_API_KEY", "AI_GATEWAY_API_KEY", "VERCEL", "VERCEL_OIDC_TOKEN", "STEWARD_MODEL", "STEWARD_GATEWAY_MODEL", "STEWARD_AI_GATEWAY"];
let saved: Record<string, string | undefined>;

beforeEach(() => {
  saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
  for (const k of KEYS) delete process.env[k];
  vi.resetModules();
});
afterEach(() => {
  for (const k of KEYS) (saved[k] === undefined ? delete process.env[k] : (process.env[k] = saved[k]));
  vi.unstubAllGlobals();
});

async function load() {
  const env = await import("@steward/adapters");
  const llm = await import("../src/llm");
  return { cfg: env.loadConfig(), llm };
}

/** Captures one Messages API request and answers with a minimal valid message. */
function capture() {
  const seen: { url: string; headers: Headers; body: any }[] = [];
  vi.stubGlobal("fetch", async (url: RequestInfo | URL, init?: RequestInit) => {
    seen.push({ url: String(url), headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) });
    return new Response(
      JSON.stringify({ id: "m", type: "message", role: "assistant", model: "x", content: [{ type: "text", text: "ok" }], stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  });
  return seen;
}

// Each test reloads every module from scratch, which is slow when the whole suite runs at once.
describe("how the agents reach a model", { timeout: 30_000 }, () => {
  it("uses the rule fallbacks when nothing is configured", async () => {
    const { cfg, llm } = await load();
    expect(cfg.ai).toBeNull();
    expect(llm.getClaude()).toBeNull();
  });

  it("prefers a direct Anthropic key", async () => {
    process.env.ANTHROPIC_API_KEY = "sk-ant-test";
    process.env.VERCEL = "1";
    const { cfg, llm } = await load();
    expect(cfg.ai).toEqual({ route: "anthropic", model: "claude-opus-5-5" });
    expect(llm.direct()).toBe(true);
  });

  it("goes through AI Gateway with a gateway key, as a bearer token, with a provider-prefixed model", async () => {
    process.env.AI_GATEWAY_API_KEY = "gw-test";
    const seen = capture();
    const { cfg, llm } = await load();
    expect(cfg.ai).toEqual({ route: "gateway-key", model: "anthropic/claude-sonnet-5" });
    await llm.getClaude()!.messages.create({ model: llm.modelId(), max_tokens: 5, messages: [{ role: "user", content: "hi" }] });
    expect(seen[0].url).toBe("https://ai-gateway.vercel.sh/v1/messages");
    expect(seen[0].headers.get("authorization")).toBe("Bearer gw-test");
    expect(seen[0].body.model).toBe("anthropic/claude-sonnet-5");
  });

  it("on a Vercel deployment with no key, signs each request with the project's OIDC token", async () => {
    process.env.VERCEL = "1";
    // A JWT-shaped token that has not expired, as `vercel env pull` writes locally.
    const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
    const token = `${b64({ alg: "none" })}.${b64({ exp: Math.floor(Date.now() / 1000) + 3600, sub: "test" })}.sig`;
    process.env.VERCEL_OIDC_TOKEN = token;
    process.env.STEWARD_MODEL = "anthropic/claude-opus-5.5";
    const seen = capture();
    const { cfg, llm } = await load();
    expect(cfg.ai).toEqual({ route: "gateway-oidc", model: "anthropic/claude-opus-5.5" });
    expect(llm.direct()).toBe(false);
    await llm.getClaude()!.messages.create({ model: llm.modelId(), max_tokens: 5, messages: [{ role: "user", content: "hi" }] });
    expect(seen[0].headers.get("authorization")).toBe(`Bearer ${token}`);
    expect(seen[0].headers.get("x-api-key")).toBeNull();
  });

  it("can be turned off on Vercel", async () => {
    process.env.VERCEL = "1";
    process.env.STEWARD_AI_GATEWAY = "off";
    expect((await load()).cfg.ai).toBeNull();
  });
});
