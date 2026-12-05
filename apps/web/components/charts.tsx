"use client";

import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { formatValue, nearestIndex, poolPaySeries, runPriceSeries, type Candle, type CurvePoint, type FillRecord } from "@steward/core";
import { CgCredit } from "./cg-credit";

const DEFAULT_W = 640;

/** Width of the chart box in CSS pixels, so the SVG draws at 1:1 and text keeps its size. */
function useWidth() {
  const ref = useRef<HTMLElement>(null);
  const [w, setW] = useState(DEFAULT_W);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/** Halo so a label stays readable where it crosses a line. */
const HALO = { stroke: "var(--panel)", strokeWidth: 3, paintOrder: "stroke" as const, strokeLinejoin: "round" as const };
const PAD = { l: 64, r: 16, t: 18, b: 30 };

/** Tracks which data point the pointer is nearest to, in viewBox x. */
function useHover(xs: number[], W: number) {
  const ref = useRef<SVGSVGElement>(null);
  const [i, setI] = useState<number | null>(null);
  const onPointerMove = (e: PointerEvent<SVGSVGElement>) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r || r.width === 0) return;
    const k = nearestIndex(xs, ((e.clientX - r.left) / r.width) * W);
    setI(k < 0 ? null : k);
  };
  return { ref, i, svgProps: { onPointerMove, onPointerDown: onPointerMove, onPointerLeave: () => setI(null) } };
}

/** Tooltip placed next to a point, flipped to the left in the right half of the chart. */
function Tip({ x, y, h, W, children }: { x: number; y: number; h: number; W: number; children: ReactNode }) {
  const left = (x / W) * 100;
  return (
    <div
      className="pointer-events-none absolute z-10 w-max max-w-[15rem] rounded-lg border border-line-strong bg-panel px-2.5 py-2 text-[0.72rem] leading-relaxed shadow-lg"
      style={{ left: `${left}%`, top: `${(y / h) * 100}%`, transform: `translate(${left > 55 ? "calc(-100% - 12px)" : "12px"}, -50%)` }}
    >
      {children}
    </div>
  );
}

function domain(values: number[], minSpanFrac = 0.04): [number, number] {
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = Math.max(hi - lo, hi * minSpanFrac);
  return [Math.max(0, lo - span * 0.15), hi + span * 0.15];
}

function YAxis({ y0, y1, y, h, W }: { y0: number; y1: number; y: (v: number) => number; h: number; W: number }) {
  const ticks = [0, 1, 2, 3].map((k) => y0 + ((y1 - y0) * k) / 3);
  return (
    <g>
      {ticks.map((t, k) => (
        <g key={k}>
          <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeWidth={1} />
          <text x={PAD.l - 8} y={y(t) + 3.5} fontSize={10} textAnchor="end" fill="var(--faint)" className="num">
            {formatValue(t, "price")}
          </text>
        </g>
      ))}
      <line x1={PAD.l} x2={W - PAD.r} y1={h - PAD.b} y2={h - PAD.b} stroke="var(--line-strong)" strokeWidth={1} />
    </g>
  );
}

/**
 * What the pool pays per token as one sale grows from a small probe to the whole position, against
 * the chart price. The shaded gap is what selling in one go gives up.
 */
export function PoolPayChart({
  points,
  chartPriceUsd,
  positionTokens,
  capSharePct = null,
  height = 230,
}: {
  points: CurvePoint[];
  chartPriceUsd: number;
  positionTokens: number;
  /** Largest single sale inside the impact limit, as a share of the position. */
  capSharePct?: number | null;
  height?: number;
}) {
  const [boxRef, W] = useWidth();
  const s = poolPaySeries(points, chartPriceUsd, positionTokens);
  const xs = s.map((p) => PAD.l + (p.sharePct / 100) * (W - PAD.l - PAD.r));
  const hover = useHover(xs, W);
  if (s.length < 2) return <p className="text-sm text-muted">Not enough Jupiter quotes to draw this token.</p>;
  const H = height;
  const [y0, y1] = domain([...s.map((p) => p.priceUsd), chartPriceUsd]);
  const x = (pct: number) => PAD.l + (pct / 100) * (W - PAD.l - PAD.r);
  const y = (v: number) => PAD.t + (1 - (v - y0) / (y1 - y0)) * (H - PAD.t - PAD.b);
  const line = s.map((p, i) => `${i ? "L" : "M"}${xs[i]},${y(p.priceUsd)}`).join("");
  const gap = `M${xs[0]},${y(chartPriceUsd)}L${xs[xs.length - 1]},${y(chartPriceUsd)}${[...s]
    .reverse()
    .map((p, k) => `L${xs[s.length - 1 - k]},${y(p.priceUsd)}`)
    .join("")}Z`;
  const last = s[s.length - 1];
  const lastY = y(last.priceUsd);
  const chartY = y(chartPriceUsd);
  // Keep the two line labels apart when the gap is small.
  const poolLabelY = Math.abs(lastY - chartY) < 22 ? Math.max(lastY, chartY) + 16 : lastY + (lastY > H - PAD.b - 20 ? -10 : 16);
  const hi = hover.i !== null ? s[hover.i] : null;
  return (
    <figure ref={boxRef as React.Ref<HTMLElement>} className="relative m-0">
      <svg ref={hover.ref} viewBox={`0 0 ${W} ${H}`} className="w-full touch-none select-none" role="img" aria-label="Price per token the pool pays by sale size, against the chart price" {...hover.svgProps}>
        <YAxis y0={y0} y1={y1} y={y} h={H} W={W} />
        {[0, 25, 50, 75, 100].map((p) => (
          <text key={p} x={x(p)} y={H - PAD.b + 16} fontSize={10} textAnchor={p === 0 ? "start" : p === 100 ? "end" : "middle"} fill="var(--faint)" className="num">
            {p}%
          </text>
        ))}
        <path d={gap} fill="var(--bad)" opacity={0.12} />
        {capSharePct !== null && capSharePct > 0 && capSharePct < 100 ? (
          <g>
            <line x1={x(capSharePct)} x2={x(capSharePct)} y1={PAD.t} y2={H - PAD.b} stroke="var(--accent-2)" strokeWidth={1.5} strokeDasharray="3 3" />
            <text x={x(capSharePct) + (x(capSharePct) > W * 0.6 ? -4 : 4)} y={PAD.t + 8} fontSize={10.5} textAnchor={x(capSharePct) > W * 0.6 ? "end" : "start"} fill="var(--muted)" {...HALO}>
              your impact limit
            </text>
          </g>
        ) : null}
        <line x1={PAD.l} x2={W - PAD.r} y1={chartY} y2={chartY} stroke="var(--muted)" strokeWidth={1.5} strokeDasharray="5 4" />
        <text x={W - PAD.r} y={chartY - 6} fontSize={11} textAnchor="end" fill="var(--muted)" {...HALO}>
          Chart price
        </text>
        <path d={line} fill="none" stroke="var(--accent)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {s.map((p, i) => (
          <circle key={i} cx={xs[i]} cy={y(p.priceUsd)} r={hover.i === i ? 5.5 : 4} fill="var(--accent)" stroke="var(--panel)" strokeWidth={2} />
        ))}
        <text x={xs[xs.length - 1] - 8} y={poolLabelY} fontSize={11} textAnchor="end" fill="var(--text)" {...HALO}>
          What the pool pays
        </text>
        {hi ? <line x1={xs[hover.i!]} x2={xs[hover.i!]} y1={PAD.t} y2={H - PAD.b} stroke="var(--line-strong)" strokeWidth={1} /> : null}
        <text x={(PAD.l + W - PAD.r) / 2} y={H - 2} fontSize={10} textAnchor="middle" fill="var(--faint)">
          Size of one sale, as a share of your position
        </text>
      </svg>
      {hi ? (
        <Tip W={W} x={xs[hover.i!]} y={y(hi.priceUsd)} h={H}>
          <div className="font-semibold">{hover.i === 0 ? "Small probe sale" : `Sell ${formatValue(hi.sharePct, "pct")} at once`}</div>
          <div className="num text-muted">
            {formatValue(hi.tokens, "tokens")} tokens for {formatValue(hi.outUsd, "usd")}
          </div>
          <div className="num">Pool pays {formatValue(hi.priceUsd, "price")} a token</div>
          <div className={`num ${hi.underChartPct > 0.5 ? "text-bad" : "text-muted"}`}>
            {formatValue(Math.abs(hi.underChartPct), "pct")} {hi.underChartPct >= 0 ? "under" : "over"} the chart
          </div>
        </Tip>
      ) : null}
      <div className="mt-1 text-right">
        <CgCredit />
      </div>
    </figure>
  );
}

/** The pool's hourly price over a run, with each sale at the price it got, the starting price and the floor. */
export function RunPriceChart({
  candles,
  fills,
  startMs,
  endMs,
  startPriceUsd,
  floorUsd = null,
  height = 240,
}: {
  candles: Candle[];
  fills: FillRecord[];
  startMs: number;
  endMs: number;
  startPriceUsd: number | null;
  floorUsd?: number | null;
  height?: number;
}) {
  // Twelve hours before the run show what the price was doing when it started.
  const [boxRef, W] = useWidth();
  const { prices, fills: marks } = runPriceSeries(candles, fills, startMs - 12 * 3_600_000, endMs);
  const H = height;
  const t0 = prices[0]?.ts ?? startMs;
  const t1 = Math.max(prices[prices.length - 1]?.ts ?? endMs, ...marks.map((m) => m.ts), t0 + 3_600_000);
  const x = (ms: number) => PAD.l + ((ms - t0) / (t1 - t0)) * (W - PAD.l - PAD.r);
  const xs = prices.map((p) => x(p.ts));
  const hover = useHover(xs, W);
  if (prices.length < 2) return <p className="text-sm text-muted">Coingecko has no hourly candles for this pool over the run yet.</p>;
  const closes = prices.map((p) => p.close);
  const minClose = Math.min(...closes);
  const showFloor = floorUsd !== null && floorUsd > 0 && floorUsd >= minClose * 0.5;
  const [y0, y1] = domain([...closes, ...marks.map((m) => m.priceUsd), ...(startPriceUsd ? [startPriceUsd] : []), ...(showFloor ? [floorUsd!] : [])], 0.02);
  const y = (v: number) => PAD.t + (1 - (v - y0) / (y1 - y0)) * (H - PAD.t - PAD.b);
  const line = prices.map((p, i) => `${i ? "L" : "M"}${xs[i]},${y(p.close)}`).join("");
  const spanH = (t1 - t0) / 3_600_000;
  const step = spanH <= 36 ? 6 : spanH <= 96 ? 24 : 48;
  const ticks: number[] = [];
  for (let t = Math.ceil(t0 / (step * 3_600_000)) * step * 3_600_000; t <= t1; t += step * 3_600_000) ticks.push(t);
  const tickLabel = (t: number) => (step < 24 ? `${new Date(t).toISOString().slice(11, 13)}:00` : new Date(t).toISOString().slice(5, 10));
  // When the run started near the right edge, its labels go on the left so they stay inside the chart.
  const startRight = x(startMs) > W * 0.6;
  const hi = hover.i !== null ? prices[hover.i] : null;
  const hiFills = hi ? marks.filter((m) => m.ts >= hi.ts - 1_800_000 && m.ts < hi.ts + 1_800_000) : [];
  return (
    <figure ref={boxRef as React.Ref<HTMLElement>} className="relative m-0">
      <svg ref={hover.ref} viewBox={`0 0 ${W} ${H}`} className="w-full touch-none select-none" role="img" aria-label="Pool price by hour with your sales" {...hover.svgProps}>
        <YAxis y0={y0} y1={y1} y={y} h={H} W={W} />
        {ticks.map((t) => (
          <text key={t} x={x(t)} y={H - PAD.b + 16} fontSize={10} textAnchor="middle" fill="var(--faint)" className="num">
            {tickLabel(t)}
          </text>
        ))}
        {startMs > t0 && startMs < t1 ? (
          <g>
            <line x1={x(startMs)} x2={x(startMs)} y1={PAD.t} y2={H - PAD.b} stroke="var(--line-strong)" strokeWidth={1} strokeDasharray="2 3" />
            <text x={x(startMs) + (startRight ? -4 : 4)} y={PAD.t + 8} fontSize={10.5} textAnchor={startRight ? "end" : "start"} fill="var(--muted)" {...HALO}>
              run starts
            </text>
          </g>
        ) : null}
        {startPriceUsd ? (
          <g>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(startPriceUsd)} y2={y(startPriceUsd)} stroke="var(--muted)" strokeWidth={1.5} strokeDasharray="5 4" />
            <text x={startRight ? PAD.l + 4 : W - PAD.r} y={y(startPriceUsd) - 6} fontSize={11} textAnchor={startRight ? "start" : "end"} fill="var(--muted)" {...HALO}>
              Price at the start
            </text>
          </g>
        ) : null}
        {showFloor ? (
          <g>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(floorUsd!)} y2={y(floorUsd!)} stroke="var(--bad)" strokeWidth={1.5} strokeDasharray="5 4" />
            <text x={PAD.l + 4} y={y(floorUsd!) + 14} fontSize={11} fill="var(--bad)" {...HALO}>
              Your floor
            </text>
          </g>
        ) : null}
        <path d={line} fill="none" stroke="var(--accent)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {hi ? (
          <g>
            <line x1={xs[hover.i!]} x2={xs[hover.i!]} y1={PAD.t} y2={H - PAD.b} stroke="var(--line-strong)" strokeWidth={1} />
            <circle cx={xs[hover.i!]} cy={y(hi.close)} r={4} fill="var(--accent)" stroke="var(--panel)" strokeWidth={2} />
          </g>
        ) : null}
        {marks.map((m, k) => (
          <circle
            key={k}
            cx={x(m.ts)}
            cy={y(m.priceUsd)}
            r={5}
            fill={m.mode === "live" ? "var(--good)" : "var(--panel)"}
            stroke={m.mode === "live" ? "var(--panel)" : "var(--good)"}
            strokeWidth={2}
          />
        ))}
      </svg>
      {hi ? (
        <Tip W={W} x={xs[hover.i!]} y={y(hi.close)} h={H}>
          <div className="font-semibold num">{formatValue(new Date(hi.ts).toISOString(), "time")}</div>
          <div className="num">Pool price {formatValue(hi.close, "price")}</div>
          <div className="num text-muted">Volume {formatValue(hi.volumeUsd, "usd")}</div>
          {hiFills.map((m) => (
            <div key={m.index} className="num text-good">
              Sale #{m.index + 1} ({m.mode}): {formatValue(m.tokens, "tokens")} at {formatValue(m.priceUsd, "price")}
            </div>
          ))}
        </Tip>
      ) : null}
      <figcaption className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.7rem] text-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 rounded bg-accent" /> Pool price, hourly close
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block size-2.5 rounded-full bg-good" /> Live sale
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block size-2.5 rounded-full border-2 border-good" /> Paper sale
        </span>
      </figcaption>
      <div className="mt-1 text-right">
        <CgCredit />
      </div>
    </figure>
  );
}

/**
 * Cost of each swap against the market, oldest on the left. Bars above the line cost money, bars
 * below it beat the other trades that minute.
 */
export function SwapCostChart({ swaps, height = 200 }: { swaps: Array<{ ts: number; costBps: number; costUsd: number; symbol: string; side: "buy" | "sell"; volumeUsd: number }>; height?: number }) {
  const [boxRef, W] = useWidth();
  const s = [...swaps].sort((a, b) => a.ts - b.ts);
  const H = height;
  const n = Math.max(s.length, 1);
  const slot = (W - PAD.l - PAD.r) / n;
  const xs = s.map((_, i) => PAD.l + slot * (i + 0.5));
  const hover = useHover(xs, W);
  if (s.length === 0) return <p className="text-sm text-muted">No priced swaps to draw.</p>;
  const lo = Math.min(0, ...s.map((x) => x.costBps));
  const hi = Math.max(0, ...s.map((x) => x.costBps));
  const pad = Math.max((hi - lo) * 0.1, 5);
  const y0 = lo - (lo < 0 ? pad : 0);
  const y1 = hi + pad;
  const y = (v: number) => PAD.t + (1 - (v - y0) / (y1 - y0)) * (H - PAD.t - PAD.b);
  const barW = Math.max(2, Math.min(18, slot * 0.7));
  const ticks = [y0, 0, y1].filter((v, i, a) => a.findIndex((u) => Math.abs(u - v) < (y1 - y0) * 0.12) === i);
  const hi2 = hover.i !== null ? s[hover.i] : null;
  return (
    <figure ref={boxRef as React.Ref<HTMLElement>} className="relative m-0">
      <svg ref={hover.ref} viewBox={`0 0 ${W} ${H}`} className="w-full touch-none select-none" role="img" aria-label="Cost of each swap against the market, in basis points" {...hover.svgProps}>
        {ticks.map((t, k) => (
          <g key={k}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} stroke={t === 0 ? "var(--line-strong)" : "var(--line)"} strokeWidth={1} />
            <text x={PAD.l - 8} y={y(t) + 3.5} fontSize={10} textAnchor="end" fill="var(--faint)" className="num">
              {formatValue(t, "bps")}
            </text>
          </g>
        ))}
        {s.map((x, i) => {
          const top = Math.min(y(0), y(x.costBps));
          const h = Math.max(2, Math.abs(y(x.costBps) - y(0)));
          return <rect key={i} x={xs[i] - barW / 2} y={top} width={barW} height={h} rx={Math.min(3, barW / 2)} fill={x.costBps > 0 ? "var(--bad)" : "var(--good)"} opacity={hover.i === null || hover.i === i ? 1 : 0.45} />;
        })}
        <text x={PAD.l + 4} y={PAD.t + 8} fontSize={10.5} fill="var(--muted)" {...HALO}>
          cost
        </text>
        {lo < 0 ? (
          <text x={PAD.l + 4} y={H - PAD.b - 6} fontSize={10.5} fill="var(--muted)" {...HALO}>
            better than the market
          </text>
        ) : null}
        <text x={(PAD.l + W - PAD.r) / 2} y={H - 8} fontSize={10} textAnchor="middle" fill="var(--faint)">
          Each bar is one swap, oldest on the left
        </text>
      </svg>
      {hi2 ? (
        <Tip W={W} x={xs[hover.i!]} y={y(hi2.costBps)} h={H}>
          <div className="font-semibold">
            {hi2.side === "sell" ? "Sold" : "Bought"} {hi2.symbol} · {formatValue(hi2.volumeUsd, "usd")}
          </div>
          <div className="num text-muted">{formatValue(new Date(hi2.ts).toISOString(), "time")}</div>
          <div className={`num ${hi2.costBps > 0 ? "text-bad" : "text-good"}`}>
            {hi2.costBps > 0 ? "Cost" : "Beat the market by"} {formatValue(Math.abs(hi2.costBps), "bps")}, {formatValue(Math.abs(hi2.costUsd), "usd")}
          </div>
        </Tip>
      ) : null}
      <div className="mt-1 text-right">
        <CgCredit />
      </div>
    </figure>
  );
}
