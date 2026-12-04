import { ImageResponse } from "next/og";
import { describeTrigger, formatValue, isArmed } from "@steward/core";
import { loadRun } from "@steward/engine";
import { C, CardFrame, OG_SIZE, Stat } from "@/lib/og-card";

export const runtime = "nodejs";
export const alt = "Steward exit run: token, status, how much is sold and for how much";
export const size = OG_SIZE;
export const contentType = "image/png";

/** Share card for an exit run, rebuilt from its event log. */
export default async function Image({ params }: { params: Promise<{ runId: string }> | { runId: string } }) {
  const { runId } = await params;
  const s = await loadRun(runId).catch(() => null);
  if (!s?.mandate || !s.plan) {
    return new ImageResponse(
      (
        <CardFrame label="EXIT RUN">
          <div style={{ display: "flex", fontSize: 64, fontWeight: 800 }}>Run not found</div>
        </CardFrame>
      ),
      size,
    );
  }
  const symbol = s.context?.symbol ?? "?";
  const pct = s.plan.targetTokens > 0 ? Math.min(100, (100 * s.soldTokens) / s.plan.targetTokens) : 0;
  const status = s.finished ? "Finished" : s.killSwitch ? "Stopped" : isArmed(s) ? "Armed, watching" : s.pendingSignature ? "Needs a signature" : s.paused ? "Paused" : "Running";
  const tone = status === "Running" ? C.good : status === "Stopped" ? C.bad : status === "Finished" ? C.muted : C.warn;
  const mode = s.mandate.mode === "live" ? "LIVE" : "PAPER";
  const t = s.mandate.trigger;
  const line = isArmed(s) && t ? `Sells nothing until ${describeTrigger(t).replace(/^when /, "")}` : s.triggered ? `Trigger fired: ${s.triggered.reason}` : s.finished ? s.finished.reason : `Up to ${s.mandate.deadlineHours} hours, at most ${s.mandate.maxImpactBps / 100}% impact per sale`;
  return new ImageResponse(
    (
      <CardFrame label="EXIT RUN" right={<div style={{ display: "flex", fontSize: 22, padding: "6px 14px", borderRadius: 10, border: `2px solid ${C.line}`, color: mode === "LIVE" ? C.warn : C.accent }}>{mode}</div>}>
        <div style={{ display: "flex", flexDirection: "column", gap: 26 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 28 }}>
            <div style={{ display: "flex", fontSize: 92, fontWeight: 800, lineHeight: 1 }}>{symbol}</div>
            <div style={{ display: "flex", alignItems: "center", gap: 12, fontSize: 32, color: tone }}>
              <div style={{ width: 18, height: 18, borderRadius: 9, background: tone, display: "flex" }} />
              {status}
            </div>
          </div>
          <div style={{ display: "flex", fontSize: 26, color: C.muted, maxWidth: 1060 }}>{line.length > 120 ? `${line.slice(0, 117)}…` : line}</div>
          <div style={{ display: "flex", gap: 64 }}>
            <Stat label="Sold" value={formatValue(pct, "pct")} />
            <Stat label="Proceeds" value={formatValue(s.proceedsUsd, "usd")} tone={C.good} />
            <Stat label="Sales" value={String(s.fills.length)} />
          </div>
          <div style={{ display: "flex", width: "100%", height: 18, borderRadius: 9, background: "#18202b" }}>
            <div style={{ display: "flex", width: `${Math.max(1.5, pct)}%`, height: 18, borderRadius: 9, background: "linear-gradient(90deg, #38bdf8, #a78bfa)" }} />
          </div>
        </div>
      </CardFrame>
    ),
    size,
  );
}
