import { describe, expect, it } from "vitest";
import { readEnv } from "./env";

describe("keep-awake", () => {
  it("pings the service's own health route on Render", () => {
    const env = readEnv({ RENDER_EXTERNAL_URL: "https://steward-api-avmj.onrender.com/" });
    expect(env.keepAwakeUrl).toBe("https://steward-api-avmj.onrender.com/health");
    expect(env.keepAwakeMs).toBe(480_000);
  });

  it("stays off locally", () => {
    expect(readEnv({}).keepAwakeUrl).toBe("");
  });

  it("can be turned off or pointed elsewhere", () => {
    expect(readEnv({ RENDER_EXTERNAL_URL: "https://x.onrender.com", KEEP_AWAKE: "false" }).keepAwakeUrl).toBe("");
    expect(readEnv({ KEEP_AWAKE_URL: "https://x.test/health", KEEP_AWAKE_MS: "60000" })).toMatchObject({
      keepAwakeUrl: "https://x.test/health",
      keepAwakeMs: 60_000,
    });
  });
});
