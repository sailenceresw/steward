import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { createApp } from "./app";
import type { FetchLike } from "./coingecko";
import { readEnv } from "./env";
import { devnetDripper } from "./drip";
import { checkGenesis } from "./genesis";
import { fileStore } from "./store";

function loadEnvFile() {
  const file = resolve(process.cwd(), ".env");
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const i = trimmed.indexOf("=");
    if (i < 1) continue;
    const key = trimmed.slice(0, i).trim();
    const value = trimmed.slice(i + 1).trim();
    if (!process.env[key]) process.env[key] = value;
  }
}

const nodeFetch: FetchLike = async (url, init) => {
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(20_000) });
  } catch (err) {
    const name = err instanceof Error ? err.name : "";
    const timedOut = name === "TimeoutError" || name === "AbortError";
    throw Object.assign(
      new Error(timedOut ? "CoinGecko or the RPC did not answer within 20 seconds. Try again in a minute." : "The proxy could not reach CoinGecko or the RPC."),
      { status: timedOut ? 504 : 502 },
    );
  }
  const text = await res.text();
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = { raw: text.slice(0, 500) };
    }
  }
  return { status: res.status, body };
};

async function pushExpo(token: string, title: string, body: string, accessToken: string, data?: { runId: string; autosign: boolean }) {
  if (!token.startsWith("ExponentPushToken")) return;
  await fetch("https://exp.host/--/api/v2/push/send", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json",
      ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
    },
    body: JSON.stringify({ to: token, title, body, sound: "default", data: { title, ...(data ?? {}) } }),
  });
}

loadEnvFile();
const env = readEnv();
const drip = await devnetDripper(env.devnetFaucetSecret, env.devnetRpc).catch((err) => {
  console.error(`Devnet drip off: ${err instanceof Error ? err.message : err}`);
  return null;
});
const app = createApp({
  env,
  store: fileStore(resolve(process.cwd(), env.dataFile)),
  fetch: nodeFetch,
  genesis: (wallet) => checkGenesis(wallet, env.mainnetRpc),
  push: (token, title, body, data) => pushExpo(token, title, body, env.expoAccessToken, data),
  drip,
});

createServer(async (req, res) => {
  try {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    const body = Buffer.concat(chunks);
    const url = `http://${req.headers.host ?? "127.0.0.1"}${req.url ?? "/"}`;
    const request = new Request(url, {
      method: req.method,
      headers: { "content-type": String(req.headers["content-type"] ?? "application/json") },
      body: req.method === "GET" || req.method === "HEAD" ? undefined : body,
    });
    const response = await app.handle(request);
    const bytes = Buffer.from(await response.arrayBuffer());
    const headers: Record<string, string> = {};
    response.headers.forEach((value, key) => {
      headers[key] = value;
    });
    res.writeHead(response.status, headers);
    res.end(bytes);
  } catch (err) {
    res.writeHead(500, {
      "content-type": "application/json",
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "content-type",
      "access-control-allow-methods": "GET,POST,OPTIONS",
    });
    res.end(JSON.stringify({ error: err instanceof Error ? err.message : "proxy error" }));
  }
}).listen(env.port, "0.0.0.0", () => {
  console.log(`Steward proxy on 0.0.0.0:${env.port} (CoinGecko ${env.apiKey ? "configured" : "missing key, sample book"}; devnet drip ${drip ? drip.faucet : "off"})`);
});

if (env.keepAwakeUrl) {
  // A request to the public URL counts as a visit, so the free instance stays up and keeps its store.
  setInterval(() => {
    void fetch(env.keepAwakeUrl, { signal: AbortSignal.timeout(20_000) }).catch((err) => {
      console.error(`Keep-awake ping failed: ${err instanceof Error ? err.message : err}`);
    });
  }, env.keepAwakeMs);
}

if (env.pollMs > 0) {
  setInterval(() => {
    void app.tick();
  }, env.pollMs);
}
