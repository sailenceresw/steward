import { ImageResponse } from "next/og";
import { formatValue } from "@steward/core";
import { getReport } from "@steward/engine";
import { C, CardFrame, OG_SIZE, Stat } from "@/lib/og-card";

export const runtime = "nodejs";
export const alt = "Steward exit report: what the holdings are marked at against what they would really sell for";
export const size = OG_SIZE;
export const contentType = "image/png";

/** Share card for an exit report. Every figure is read from the stored report and formatted like the page. */
export default async function Image({ params }: { params: Promise<{ scanId: string }> | { scanId: string } }) {
  const { scanId } = await params;
  const r = await getReport(scanId).catch(() => null);
  if (!r) {
    return new ImageResponse(
      (
        <CardFrame label="EXIT REPORT">
          <div style={{ display: "flex", fontSize: 64, fontWeight: 800 }}>Report not found</div>
        </CardFrame>
      ),
      size,
    );
  }
  const marked = r.totals.marked.value;
  const real = r.totals.realisable.value;
  const gapPct = marked > 0 ? (1 - real / marked) * 100 : 0;
  const worst = r.holdings
    .filter((h) => typeof h.values.haircut.value === "number" && h.values.marked.value >= 1)
    .sort((a, b) => (b.values.haircut.value ?? 0) - (a.values.haircut.value ?? 0))
    .slice(0, 3);
  return new ImageResponse(
    (
      <CardFrame label="EXIT REPORT" right={<div style={{ display: "flex", fontSize: 22, color: C.muted }}>{`${r.wallet.slice(0, 4)}…${r.wallet.slice(-4)} · ${r.holdings.length} tokens`}</div>}>
        <div style={{ display: "flex", flexDirection: "column", gap: 28 }}>
          <div style={{ display: "flex", fontSize: 44, fontWeight: 700, lineHeight: 1.15 }}>What this wallet would really get if it sold today</div>
          <div style={{ display: "flex", gap: 64 }}>
            <Stat label="Marked at" value={formatValue(marked, "usd")} />
            <Stat label="Sells for, each token in one swap" value={formatValue(real, "usd")} tone={C.good} />
            <Stat label="Gap" value={formatValue(gapPct, "pct")} tone={gapPct >= 5 ? C.warn : C.text} />
          </div>
          {worst.length ? (
            <div style={{ display: "flex", gap: 16 }}>
              {worst.map((h) => (
                <div key={h.mint} style={{ display: "flex", gap: 12, alignItems: "center", padding: "10px 18px", borderRadius: 12, border: `2px solid ${C.line}`, background: C.panel, fontSize: 24 }}>
                  <div style={{ display: "flex", fontWeight: 700 }}>{h.symbol}</div>
                  <div style={{ display: "flex", color: C.warn }}>{`-${formatValue((h.values.haircut.value as number) / 100, "pct")}`}</div>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </CardFrame>
    ),
    size,
  );
}
