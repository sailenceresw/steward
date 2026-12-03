"use client";

import { useEffect, useState } from "react";
import { formatValue, type Tranche } from "@steward/core";

type Item = Tranche & { status?: string };

const STATUS_COLOR: Record<string, string> = {
  pending: "var(--accent)",
  blocked: "var(--warn)",
  awaiting_signature: "var(--warn)",
  filled: "var(--good)",
  skipped: "var(--bad)",
};

/** Tranche sizes over time, with the pool's typical volume for each hour behind them. */
export function Timeline({ tranches, start, deadline, profile }: { tranches: Item[]; start: string; deadline: string; profile?: number[] }) {
  // The "now" marker is set after mount so the server and browser render the same markup.
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);
  const t0 = Date.parse(start);
  const t1 = Date.parse(deadline);
  const span = Math.max(t1 - t0, 3_600_000);
  const W = 800;
  const H = 150;
  const pad = 24;
  const maxSize = Math.max(...tranches.map((t) => t.sizeTokens), 1e-12);
  const x = (ms: number) => pad + ((ms - t0) / span) * (W - 2 * pad);
  const hours: number[] = [];
  for (let t = Math.ceil(t0 / 3_600_000) * 3_600_000; t < t1; t += 3_600_000) hours.push(t);
  const vmax = profile ? Math.max(...profile, 1) : 1;
  const barW = Math.max(3, Math.min(18, ((W - 2 * pad) / Math.max(hours.length, 1)) * 0.7));
  const days: number[] = [];
  for (let d = Math.ceil(t0 / 86_400_000) * 86_400_000; d < t1; d += 86_400_000) days.push(d);
  return (
    <svg viewBox={`0 0 ${W} ${H + 24}`} className="w-full" role="img" aria-label="Tranche timeline">
      {profile
        ? hours.map((t) => {
            const v = profile[new Date(t).getUTCHours()] ?? 0;
            const h = (v / vmax) * (H - 20);
            return <rect key={`v${t}`} x={x(t) - barW / 2} y={H - h} width={barW} height={h} rx={2} fill="var(--panel-3)" />;
          })
        : null}
      {days.map((d) => (
        <g key={d}>
          <line x1={x(d)} x2={x(d)} y1={0} y2={H} stroke="var(--line)" strokeDasharray="3 3" />
          {x(d) < W - pad - 70 ? (
            <text x={x(d) + 3} y={H + 16} fontSize={10} fill="var(--faint)">
              {new Date(d).toISOString().slice(5, 10)}
            </text>
          ) : null}
        </g>
      ))}
      <line x1={pad} x2={W - pad} y1={H} y2={H} stroke="var(--muted)" strokeWidth={0.5} />
      {tranches.map((t) => {
        const h = Math.max(3, (t.sizeTokens / maxSize) * (H - 30));
        const cx = x(Date.parse(t.at));
        return (
          <g key={t.index}>
            <rect x={cx - barW / 2} y={H - h} width={barW} height={h} rx={2} fill={STATUS_COLOR[t.status ?? "pending"] ?? "var(--accent)"}>
              <title>{`#${t.index + 1} ${t.at.slice(0, 16).replace("T", " ")} UTC · ${formatValue(t.sizeTokens, "tokens")} tokens · est. ${formatValue(t.expectedImpactBps, "bps")}${t.status ? ` · ${t.status}` : ""}`}</title>
            </rect>
          </g>
        );
      })}
      {now !== null && now > t0 && now < t1 ? (
        <g>
          <line x1={x(now)} x2={x(now)} y1={12} y2={H} stroke="var(--accent-2)" strokeWidth={1.5} />
          <text x={x(now)} y={10} fontSize={10} textAnchor="middle" fill="var(--accent-2)">
            now
          </text>
        </g>
      ) : null}
      <line x1={W - pad} x2={W - pad} y1={0} y2={H} stroke="var(--bad)" strokeWidth={1} strokeDasharray="2 3" />
      <text x={W - pad} y={H + 16} fontSize={10} textAnchor="end" fill="var(--bad)">
        deadline
      </text>
    </svg>
  );
}
