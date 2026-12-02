"use client";

import { useState } from "react";
import { formatValue, type Sourced } from "@steward/core";
import { Val } from "./val";

type Strategy = { name: string; proceedsUsd: number; unsoldTokens: number; unsoldValueUsd: number; totalUsd: number; vsSellAllBps: number };
type Result = {
  symbol: string;
  startAt: string;
  endAt: string;
  startPriceUsd: number;
  endPriceUsd: number;
  positionTokens: number;
  depthSource: string;
  method: string[];
  strategies: Strategy[];
  replay: Array<{ at: string; plannedTokens: number; soldTokens: number; priceUsd: number; impactBps: number; proceedsUsd: number; hourVolumeUsd: number }>;
  sources: Sourced<unknown>[];
  params: { positionUsdAtStart: number };
};

const NAMES: Record<string, string> = { sell_all_now: "Sell all at once", steward_plan: "Steward plan", hold: "Hold to deadline" };

export function BacktestView({ initialMint, initialUsd }: { initialMint: string; initialUsd: number }) {
  const [f, setF] = useState({ mint: initialMint, positionUsd: initialUsd, startDaysAgo: 7, deadlineHours: 72, maxImpactBps: 200, maxParticipationPct: 10 });
  const [busy, setBusy] = useState(false);
  const [r, setR] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/backtest", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(f) });
      const j = await res.json();
      if (!res.ok || j.error) throw new Error(j.error ?? `HTTP ${res.status}`);
      setR(j);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const num = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: Number(e.target.value) });
  const best = r ? Math.max(...r.strategies.map((s) => s.totalUsd)) : 0;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold">Backtest</h1>
        <p className="text-sm text-muted">Replays an exit on past pool data and compares selling all at once, the Steward plan and holding. Every figure is an estimate; the method is listed below.</p>
      </div>
      <form onSubmit={run} className="card grid gap-3 p-5 md:grid-cols-6">
        <label className="text-xs text-muted md:col-span-6">
          Token mint
          <input className="input mt-1 font-mono" value={f.mint} onChange={(e) => setF({ ...f, mint: e.target.value.trim() })} required />
        </label>
        <label className="text-xs text-muted">Position at start (USD)<input className="input mt-1" type="number" min={10} value={f.positionUsd} onChange={num("positionUsd")} /></label>
        <label className="text-xs text-muted">Start (days ago)<input className="input mt-1" type="number" min={1} max={30} step="0.5" value={f.startDaysAgo} onChange={num("startDaysAgo")} /></label>
        <label className="text-xs text-muted">Deadline (hours)<input className="input mt-1" type="number" min={1} max={240} value={f.deadlineHours} onChange={num("deadlineHours")} /></label>
        <label className="text-xs text-muted">Impact cap (bps)<input className="input mt-1" type="number" min={5} max={2000} value={f.maxImpactBps} onChange={num("maxImpactBps")} /></label>
        <label className="text-xs text-muted">% of volume<input className="input mt-1" type="number" min={1} max={50} value={f.maxParticipationPct} onChange={num("maxParticipationPct")} /></label>
        <div className="flex items-end">
          <button className="btn btn-primary w-full justify-center" disabled={busy || !f.mint}>{busy ? "Replaying…" : "Run backtest"}</button>
        </div>
      </form>
      {error ? <div className="rounded-lg bg-bad-soft p-3 text-sm text-bad">{error}</div> : null}
      {r ? (
        <>
          <p className="text-sm text-muted">
            {r.symbol}: {formatValue(r.positionTokens, "tokens")} tokens ({formatValue(r.params.positionUsdAtStart, "usd")}) from {r.startAt.slice(0, 16).replace("T", " ")} to {r.endAt.slice(0, 16).replace("T", " ")} UTC. Price {formatValue(r.startPriceUsd, "price")} → {formatValue(r.endPriceUsd, "price")}.
          </p>
          <div className="grid gap-4 md:grid-cols-3">
            {r.strategies.map((s) => (
              <div key={s.name} className={`card p-4 ${s.totalUsd === best ? "border-good" : ""}`}>
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold">{NAMES[s.name]}</span>
                  <span className="chip bg-warn-soft text-warn">estimate</span>
                </div>
                <div className="mt-2 text-2xl font-semibold num">{formatValue(s.totalUsd, "usd")}</div>
                <div className="mt-1 text-xs text-muted num">
                  {s.name === "sell_all_now" ? "baseline" : `${s.vsSellAllBps >= 0 ? "+" : ""}${formatValue(s.vsSellAllBps, "bps")} vs selling all at once`}
                </div>
                <div className="mt-3 h-2 rounded bg-panel-2">
                  <div className={`h-2 rounded ${s.name === "steward_plan" ? "bg-accent" : "bg-muted"}`} style={{ width: `${(100 * s.totalUsd) / Math.max(best, 1e-9)}%` }} />
                </div>
                {s.name === "steward_plan" && s.unsoldTokens > 0 ? (
                  <p className="mt-2 text-xs text-warn">{formatValue(s.unsoldTokens, "tokens")} tokens unsold at the deadline, valued at the end price.</p>
                ) : null}
              </div>
            ))}
          </div>
          <div className="card max-h-80 overflow-auto p-4">
            <h2 className="text-sm font-semibold">Plan replay</h2>
            <table className="mt-2 w-full text-xs num">
              <thead className="text-left text-muted">
                <tr>
                  <th className="font-medium">Hour (UTC)</th>
                  <th className="text-right font-medium">Planned</th>
                  <th className="text-right font-medium">Sold</th>
                  <th className="text-right font-medium">Price</th>
                  <th className="text-right font-medium">Hour volume</th>
                  <th className="text-right font-medium">Impact</th>
                  <th className="text-right font-medium">Proceeds</th>
                </tr>
              </thead>
              <tbody>
                {r.replay.map((x) => (
                  <tr key={x.at} className="border-t border-line">
                    <td>{x.at.slice(0, 16).replace("T", " ")}</td>
                    <td className="text-right">{formatValue(x.plannedTokens, "tokens")}</td>
                    <td className="text-right">{formatValue(x.soldTokens, "tokens")}</td>
                    <td className="text-right">{formatValue(x.priceUsd, "price")}</td>
                    <td className="text-right">{formatValue(x.hourVolumeUsd, "usd")}</td>
                    <td className="text-right">{formatValue(x.impactBps, "bps")}</td>
                    <td className="text-right">{formatValue(x.proceedsUsd, "usd")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="card p-4 text-sm">
            <h2 className="font-semibold">Method</h2>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-muted">
              {r.method.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
            <h3 className="mt-3 font-semibold">Data used</h3>
            <ul className="mt-1 space-y-1 text-xs text-muted">
              {r.sources.slice(0, 12).map((s) => (
                <li key={s.id}>
                  <Val v={s} /> · {s.source.endpoint}
                </li>
              ))}
            </ul>
          </div>
        </>
      ) : null}
    </div>
  );
}
