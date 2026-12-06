import { ImageResponse } from "next/og";
import { formatValue } from "@steward/core";
import { loadRun } from "@steward/engine";
import { ACTION_HEADERS } from "@/lib/actions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Square card image for a run's Blink: token, progress and proceeds. */
export async function GET(_req: Request, ctx: { params: Promise<{ runId: string }> }) {
  const { runId } = await ctx.params;
  const s = await loadRun(runId).catch(() => null);
  const symbol = s?.context?.symbol ?? "Steward";
  const pct = s?.plan && s.plan.targetTokens > 0 ? Math.min(100, (100 * s.soldTokens) / s.plan.targetTokens) : 0;
  const status = !s?.mandate ? "Run not found" : s.finished ? "Finished" : s.killSwitch ? "Stopped" : s.pendingSignature ? "Needs your signature" : "Running";
  const tone = status === "Running" ? "#34d399" : status === "Needs your signature" ? "#fbbf24" : status === "Stopped" ? "#fb7185" : "#8b96a8";
  const mode = s?.mandate?.mode === "live" ? "LIVE" : "PAPER";
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 56, background: "#06080c", color: "#e6ebf2", fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <div style={{ width: 52, height: 52, borderRadius: 14, background: "linear-gradient(135deg, #38bdf8, #a78bfa)", display: "flex" }} />
            <div style={{ fontSize: 30, fontWeight: 700, letterSpacing: 6 }}>STEWARD</div>
          </div>
          <div style={{ display: "flex", fontSize: 22, padding: "8px 16px", borderRadius: 10, border: "2px solid #263142", color: mode === "LIVE" ? "#fbbf24" : "#7dd3fc" }}>{mode}</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ fontSize: 28, color: "#8b96a8", letterSpacing: 3 }}>EXIT RUN</div>
          <div style={{ fontSize: 96, fontWeight: 800, lineHeight: 1 }}>{symbol}</div>
          <div style={{ display: "flex", alignItems: "center", gap: 14, fontSize: 30, color: tone }}>
            <div style={{ width: 18, height: 18, borderRadius: 9, background: tone, display: "flex" }} />
            {status}
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 34 }}>
            <div style={{ display: "flex" }}>Sold {formatValue(pct, "pct")}</div>
            <div style={{ display: "flex", color: "#34d399" }}>{formatValue(s?.proceedsUsd ?? 0, "usd")}</div>
          </div>
          <div style={{ display: "flex", width: "100%", height: 22, borderRadius: 11, background: "#18202b" }}>
            <div style={{ display: "flex", width: `${Math.max(2, pct)}%`, height: 22, borderRadius: 11, background: "linear-gradient(90deg, #38bdf8, #a78bfa)" }} />
          </div>
          <div style={{ fontSize: 22, color: "#5b6678", display: "flex" }}>Eight safety checks before every sale · Data by Coingecko API · routing by Jupiter</div>
        </div>
      </div>
    ),
    { width: 800, height: 800, headers: { ...ACTION_HEADERS, "Cache-Control": "public, max-age=60" } },
  );
}
