import { ApiError, rateLimit } from "@/lib/api";
import { INSTRUCTIONS, SERVER_INFO, TOOLS } from "@/lib/mcp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Protocol versions this server speaks. A client asking for one of these gets it back. */
const VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, Authorization, Mcp-Protocol-Version, Mcp-Session-Id, Last-Event-Id",
};

type Rpc = { jsonrpc: "2.0"; id?: string | number | null; method: string; params?: Record<string, any> };

const result = (id: Rpc["id"], r: unknown) => ({ jsonrpc: "2.0", id, result: r });
const failure = (id: Rpc["id"], code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

async function dispatch(req: Request, m: Rpc) {
  switch (m.method) {
    case "initialize": {
      const asked = String(m.params?.protocolVersion ?? "");
      return result(m.id, {
        protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions: INSTRUCTIONS,
      });
    }
    case "ping":
      return result(m.id, {});
    case "tools/list":
      return result(m.id, {
        tools: TOOLS.map((t) => ({
          name: t.name,
          title: t.title,
          description: t.description,
          inputSchema: t.inputSchema,
          annotations: { title: t.title, readOnlyHint: true, destructiveHint: false, openWorldHint: true },
        })),
      });
    case "tools/call": {
      const tool = TOOLS.find((t) => t.name === m.params?.name);
      if (!tool) return failure(m.id, -32602, `Unknown tool: ${m.params?.name}`);
      try {
        if (tool.heavy) await rateLimit(req, "mcp-heavy", 3, 10 * 60_000);
        const out = await tool.call((m.params?.arguments ?? {}) as Record<string, unknown>);
        return result(m.id, {
          content: [{ type: "text", text: JSON.stringify(out, null, 2) }],
          structuredContent: out && typeof out === "object" && !Array.isArray(out) ? out : { result: out },
        });
      } catch (err) {
        // Tool errors go back to the model as a result it can read, not as a protocol error.
        return result(m.id, { content: [{ type: "text", text: (err as Error).message }], isError: true });
      }
    }
    default:
      return failure(m.id, -32601, `Method not found: ${m.method}`);
  }
}

/**
 * Remote MCP server over Streamable HTTP. Stateless: every POST is answered with plain JSON,
 * no session and no event stream, which the transport allows.
 */
export async function POST(req: Request) {
  try {
    await rateLimit(req, "mcp", 120, 60_000);
  } catch (err) {
    return Response.json(failure(null, -32000, (err as ApiError).message), { status: 429, headers: CORS });
  }
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json(failure(null, -32700, "Parse error"), { status: 400, headers: CORS });
  }
  const msgs = (Array.isArray(body) ? body : [body]) as Rpc[];
  if (msgs.some((m) => !m || m.jsonrpc !== "2.0" || typeof m.method !== "string")) {
    return Response.json(failure(null, -32600, "Invalid request"), { status: 400, headers: CORS });
  }
  // Notifications and responses carry no id and get no reply.
  const calls = msgs.filter((m) => m.id !== undefined && m.id !== null);
  if (calls.length === 0) return new Response(null, { status: 202, headers: CORS });
  const replies = await Promise.all(calls.map((m) => dispatch(req, m)));
  return Response.json(Array.isArray(body) ? replies : replies[0], { headers: CORS });
}

export function GET() {
  return new Response("This MCP server answers POST requests only.", { status: 405, headers: { ...CORS, Allow: "POST, OPTIONS" } });
}

export const DELETE = GET;

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}
