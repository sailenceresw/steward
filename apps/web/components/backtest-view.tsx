"use client";

import { useState } from "react";
import { Award, ChevronDown, FlaskConical, Info, Play } from "lucide-react";
import { formatValue, type Sourced } from "@steward/core";
import { Badge, Banner, EmptyState, Spinner, TokenAvatar, utc } from "./ui";
import { Val } from "./val";
import { CgCredit } from "./cg-credit";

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

const NAMES: Record<string, { title: string; text: string }> = {
  sell_all_now: { title: "Sell all at once", text: "One market sale at the start." },
  steward_plan: { title: "Steward plan", text: "Tranches in the busiest hours, within your limits." },
  naive_dca: { title: "Naive DCA", text: "Equal hourly sales to the deadline, whatever the volume or impact." },
  hold: { title: "Hold to the deadline", text: "Do nothing and keep the tokens." },
};

const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function BacktestView({ initialMint, initialUsd }: { initialMint: string; initialUsd: number }) {
  const [f, setF] = useState({ mint: initialMint, positionUsd: initialUsd, startDaysAgo: 7, deadlineHours: 72, maxImpactBps: 200, maxParticipationPct: 10 });
  const [busy, setBusy] = useState(false);
  const [r, setR] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showReplay, setShowReplay] = useState(false);

  async function run(e: React.FormEvent) {
    e.preventDefault();
    if (!ADDRESS.test(f.mint)) return setError("Enter a valid token mint address.");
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

  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: Number(e.target.value) });
  const best = r ? Math.max(...r.strategies.map((s) => s.totalUsd)) : 0;
  const winner = r?.strategies.find((s) => s.totalUsd === best);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2.5 text-2xl font-semibold tracking-tight sm:text-3xl">
          <FlaskConical className="text-accent" /> Backtest
        </h1>
        <p className="mt-1.5 max-w-2xl text-sm text-muted">
          What if you had started exiting a few days ago? Steward replays its plan on real past trading and compares it with selling everything at once or holding. Every result is an estimate from past Coingecko pool data and today's Jupiter quotes, and the method is shown with it.
        </p>
      </div>

      <form onSubmit={run} className="card p-5">
        <label className="block">
          <span className="label">Token mint address</span>
          <input className="input font-mono text-[0.85rem]" placeholder="Paste a Solana token mint" value={f.mint} onChange={(e) => setF({ ...f, mint: e.target.value.trim() })} required spellCheck={false} />
        </label>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <label className="block">
            <span className="label">Position size</span>
            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-faint">$</span>
              <input className="input pl-6" type="number" min={10} value={f.positionUsd} onChange={set("positionUsd")} />
            </div>
          </label>
          <label className="block">
            <span className="label">Start, days ago</span>
            <input className="input" type="number" min={1} max={30} step="0.5" value={f.startDaysAgo} onChange={set("startDaysAgo")} />
          </label>
          <label className="block">
            <span className="label">Deadline, hours</span>
            <input className="input" type="number" min={1} max={240} value={f.deadlineHours} onChange={set("deadlineHours")} />
          </label>
          <label className="block">
            <span className="label flex justify-between">
              Max impact <b className="text-text num">{f.maxImpactBps / 100}%</b>
            </span>
            <input type="range" min={0.25} max={10} step={0.25} value={f.maxImpactBps / 100} onChange={(e) => setF({ ...f, maxImpactBps: Math.round(Number(e.target.value) * 100) })} className="mt-3" />
          </label>
          <label className="block">
            <span className="label flex justify-between">
              Share of volume <b className="text-text num">{f.maxParticipationPct}%</b>
            </span>
            <input type="range" min={1} max={50} step={1} value={f.maxParticipationPct} onChange={set("maxParticipationPct")} className="mt-3" />
          </label>
        </div>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button className="btn btn-primary" disabled={busy || !f.mint}>
            {busy ? <Spinner size={15} /> : <Play size={15} />} {busy ? "Replaying past trading" : "Run backtest"}
          </button>
          <span className="text-xs text-faint">Takes about half a minute.</span>
        </div>
      </form>

      {error ? <Banner tone="bad" title="Backtest failed">{error}</Banner> : null}

      {!r && !busy && !error ? (
        <div className="card">
          <EmptyState icon={<FlaskConical size={18} />} title="No backtest yet">
            Open a token from an exit report and press Backtest, or paste any Solana token mint above.
          </EmptyState>
        </div>
      ) : null}

      {r ? (
        <div className="rise space-y-5">
          <div className="flex flex-wrap items-center gap-4">
            <TokenAvatar symbol={r.symbol} mint={f.mint} />
            <div>
              <div className="font-semibold">
                {r.symbol} · {formatValue(r.params.positionUsdAtStart, "usd")} position
              </div>
              <div className="text-sm text-muted">
                {utc(r.startAt)} to {utc(r.endAt)} · price {formatValue(r.startPriceUsd, "price")} → {formatValue(r.endPriceUsd, "price")}{" "}
                <span className={r.endPriceUsd >= r.startPriceUsd ? "text-good" : "text-bad"}>
                  ({r.endPriceUsd >= r.startPriceUsd ? "+" : ""}
                  {formatValue((r.endPriceUsd / r.startPriceUsd - 1) * 100, "pct")})
                </span>
              </div>
            </div>
            <Badge tone="warn" className="ml-auto">
              <Info size={11} /> Estimates
            </Badge>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {r.strategies.map((s) => {
              const isBest = s === winner;
              const n = NAMES[s.name] ?? { title: s.name, text: "" };
              return (
                <div key={s.name} className={`card relative p-5 ${isBest ? "ring-2 ring-[color-mix(in_srgb,var(--good)_60%,transparent)]" : ""}`}>
                  {isBest ? (
                    <span className="absolute -top-2.5 left-4">
                      <Badge tone="good">
                        <Award size={11} /> Best outcome
                      </Badge>
                    </span>
                  ) : null}
                  <div className="font-semibold">{n.title}</div>
                  <div className="text-xs text-muted">{n.text}</div>
                  <div className="mt-3 text-[1.7rem] font-semibold tracking-tight num">{formatValue(s.totalUsd, "usd")}</div>
                  <div className={`text-xs font-medium num ${s.name === "sell_all_now" ? "text-faint" : s.vsSellAllBps >= 0 ? "text-good" : "text-bad"}`}>
                    {s.name === "sell_all_now" ? "Baseline" : `${s.vsSellAllBps >= 0 ? "+" : ""}${formatValue(s.vsSellAllBps / 100, "pct")} vs selling all at once`}
                  </div>
                  <div className="mt-4 h-2 overflow-hidden rounded-full bg-panel-3">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${(100 * s.totalUsd) / Math.max(best, 1e-9)}%`, background: s.name === "steward_plan" ? "linear-gradient(90deg, var(--accent), var(--accent-2))" : "var(--faint)" }}
                    />
                  </div>
                  {s.name === "steward_plan" && s.unsoldTokens > 0 ? (
                    <p className="mt-3 text-xs text-warn">{formatValue(s.unsoldTokens, "tokens")} tokens were still unsold at the deadline, counted at the end price.</p>
                  ) : null}
                </div>
              );
            })}
          </div>

          <div className="card overflow-hidden">
            <button className="flex w-full items-center justify-between px-5 py-3.5 text-left font-semibold hover:bg-panel-2" onClick={() => setShowReplay((x) => !x)} aria-expanded={showReplay}>
              Hour-by-hour replay <ChevronDown size={16} className={`transition-transform ${showReplay ? "rotate-180" : ""}`} />
            </button>
            {showReplay ? (
              <div className="max-h-96 overflow-auto border-t border-line">
                <table className="table num text-xs">
                  <thead className="sticky top-0 bg-panel">
                    <tr>
                      <th>Hour</th>
                      <th className="!text-right">Planned</th>
                      <th className="!text-right">Sold</th>
                      <th className="!text-right">Price</th>
                      <th className="!text-right">Hour volume</th>
                      <th className="!text-right">Impact</th>
                      <th className="!text-right">Proceeds</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.replay.map((x) => (
                      <tr key={x.at}>
                        <td>{utc(x.at)}</td>
                        <td className="text-right">{formatValue(x.plannedTokens, "tokens")}</td>
                        <td className="text-right">{formatValue(x.soldTokens, "tokens")}</td>
                        <td className="text-right">{formatValue(x.priceUsd, "price")}</td>
                        <td className="text-right">{formatValue(x.hourVolumeUsd, "usd")}</td>
                        <td className="text-right">{formatValue(x.impactBps / 100, "pct")}</td>
                        <td className="text-right">{formatValue(x.proceedsUsd, "usd")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </div>

          <details open className="card group p-5 text-sm">
            <summary className="flex cursor-pointer list-none items-center justify-between font-semibold">
              How this was estimated <ChevronDown size={16} className="transition-transform group-open:rotate-180" />
            </summary>
            <ul className="mt-3 list-disc space-y-1.5 pl-5 text-muted">
              {r.method.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
            <h3 className="mt-4 font-semibold">Data used</h3>
            <ul className="mt-2 space-y-1 text-xs text-muted">
              {r.sources.slice(0, 12).map((s) => (
                <li key={s.id}>
                  <Val v={s} /> · <span className="font-mono">{s.source.endpoint}</span>
                </li>
              ))}
            </ul>
            <CgCredit className="mt-3" />
          </details>
        </div>
      ) : null}
    </div>
  );
}
