/**
 * End-to-end smoke test of the built web app, with no browser and no paid API calls.
 *
 *   pnpm build && pnpm smoke            starts `next start` on a free port with an empty event log
 *   pnpm smoke https://your-deploy      checks a running deployment instead
 *
 * It requests the pages and API routes a judge touches first and checks what comes back:
 * status codes, the page text that says the right thing rendered, the Solana Actions rules, the
 * MCP handshake and tool list, and that bad input gets a clear 400 instead of a crash.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtemp } from "node:fs/promises";
import { createServer } from "node:net";
import os from "node:os";
import path from "node:path";

type Check = { name: string; run: (base: string) => Promise<void> };

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

async function get(base: string, p: string, init?: RequestInit) {
  const res = await fetch(base + p, { redirect: "manual", ...init });
  return { res, text: await res.text() };
}

function page(p: string, mustContain: string[]): Check {
  return {
    name: `GET ${p}`,
    run: async (base) => {
      const { res, text } = await get(base, p);
      assert(res.status === 200, `status ${res.status}`);
      assert(res.headers.get("content-type")?.includes("text/html"), "not HTML");
      for (const s of mustContain) assert(text.includes(s), `missing "${s}"`);
    },
  };
}

async function mcp(base: string, body: unknown) {
  const res = await fetch(base + "/api/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json()) as any };
}

const CHECKS: Check[] = [
  page("/", ["Steward", "Exit desk"]),
  page("/results", ["Steward"]),
  page("/about", ["Steward"]),
  page("/runs", ["Steward"]),
  page("/backtest", ["Steward"]),
  {
    name: "GET /api/health",
    run: async (base) => {
      const { res, text } = await get(base, "/api/health");
      assert(res.status === 200, `status ${res.status}`);
      const h = JSON.parse(text);
      assert(h.coingecko === true, "Coingecko key not configured");
      assert(typeof h.liveEnabled === "boolean", "no liveEnabled flag");
    },
  },
  {
    name: "GET /actions.json maps runs to Solana Actions",
    run: async (base) => {
      const { res, text } = await get(base, "/actions.json");
      assert(res.status === 200, `status ${res.status}`);
      const rules = JSON.parse(text).rules as { pathPattern: string; apiPath: string }[];
      assert(rules?.some((r) => r.pathPattern.startsWith("/run/") && r.apiPath.startsWith("/api/actions/run/")), "no /run/* rule");
    },
  },
  {
    name: "MCP initialize and tools/list",
    run: async (base) => {
      const init = await mcp(base, { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "smoke", version: "1" } } });
      assert(init.status === 200 && init.json.result?.serverInfo, "initialize failed");
      const list = await mcp(base, { jsonrpc: "2.0", id: 2, method: "tools/list" });
      const names: string[] = list.json.result?.tools?.map((t: { name: string }) => t.name) ?? [];
      for (const n of ["build_exit_report", "preview_exit_plan", "run_status", "execution_report"]) assert(names.includes(n), `tool ${n} missing`);
      for (const t of list.json.result.tools) assert(t.annotations?.readOnlyHint === true, `${t.name} is not read-only`);
    },
  },
  {
    name: "POST /api/report refuses an address that is not Solana",
    run: async (base) => {
      const { res, text } = await get(base, "/api/report", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: "0xnot-solana" }) });
      assert(res.status === 400, `status ${res.status}`);
      assert(JSON.parse(text).error?.includes("Solana"), "no readable error");
    },
  },
  {
    name: "Run controls refuse a caller without the owner token",
    run: async (base) => {
      const { res } = await get(base, "/api/runs/does-not-exist/control", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "pause" }) });
      assert(res.status >= 400 && res.status < 500, `status ${res.status}`);
    },
  },
  {
    name: "Cron tick refuses a request without the secret",
    run: async (base) => {
      const { res } = await get(base, "/api/cron/tick");
      assert(res.status === 401 || res.status === 403, `status ${res.status}`);
    },
  },
];

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.listen(0, () => {
      const port = (srv.address() as { port: number }).port;
      srv.close(() => resolve(port));
    });
    srv.on("error", reject);
  });
}

async function startLocal(): Promise<{ base: string; proc: ChildProcess }> {
  const port = await freePort();
  const dataDir = await mkdtemp(path.join(os.tmpdir(), "steward-smoke-"));
  const proc = spawn("pnpm", ["--filter", "@steward/web", "exec", "next", "start", "-p", String(port)], {
    env: {
      ...process.env,
      // A placeholder key: none of the checked routes calls Coingecko.
      COINGECKO_API_KEY: process.env.COINGECKO_API_KEY || "smoke-test-placeholder",
      CRON_SECRET: "smoke-test-secret",
      STEWARD_DATA_DIR: dataDir,
      SUPABASE_URL: "",
      SUPABASE_SERVICE_ROLE_KEY: "",
      TELEGRAM_BOT_TOKEN: "",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  proc.stdout?.on("data", (d) => (log += d));
  proc.stderr?.on("data", (d) => (log += d));
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 60; i++) {
    if (proc.exitCode !== null) throw new Error(`next start exited early:\n${log}`);
    try {
      if ((await fetch(base + "/api/health")).ok) return { base, proc };
    } catch {
      // Not listening yet.
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  proc.kill();
  throw new Error(`next start did not answer in 30 seconds:\n${log}`);
}

async function main() {
  const target = process.argv[2];
  const local = target ? null : await startLocal();
  const base = (target ?? local!.base).replace(/\/$/, "");
  console.log(`Smoke test against ${base}\n`);
  let failed = 0;
  for (const c of CHECKS) {
    const t = Date.now();
    try {
      await c.run(base);
      console.log(`  ok    ${c.name} (${Date.now() - t} ms)`);
    } catch (err) {
      failed++;
      console.log(`  FAIL  ${c.name}: ${(err as Error).message}`);
    }
  }
  local?.proc.kill();
  console.log(`\n${CHECKS.length - failed} of ${CHECKS.length} passed`);
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
