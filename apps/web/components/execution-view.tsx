"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowLeft, ArrowUpRight, Gauge, Layers, ListOrdered, RefreshCw } from "lucide-react";
import { formatValue, type ExecutionRow, type ExecutionTotals, type Source, type SwapLeg, type TokenLeak } from "@steward/core";
import { SwapCostChart } from "./charts";
import { Panel } from "./desk";
import { Badge, Banner, EmptyState, Kpi, shortAddr, Spinner, TokenAvatar, utc } from "./ui";
import { Val } from "./val";
import { CgCredit } from "./cg-credit";

type Report = {
  wallet: string;
  from: string;
  to: string;
  builtAt: string;
  rows: ExecutionRow[];
  unpriced: Array<SwapLeg & { symbol: string; reason: string }>;
  notChecked: number;
  truncated: boolean;
  tradesRead: number;
  totals: ExecutionTotals;
  byToken: TokenLeak[];
  sources: Source[];
};

const solscan = (tx: string) => `https://solscan.io/tx/${tx}`;
const costTone = (bps: number) => (bps > 50 ? "text-bad" : bps > 0 ? "text-warn" : "text-good");

/** A wallet's recent swaps scored against the market price in the same pool and minute. */
export function ExecutionView({ wallet }: { wallet: string }) {
  const [r, setR] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/execution?wallet=${encodeURIComponent(wallet)}`);
      const j = await res.json();
      if (!res.ok || j.error) throw new Error(j.error ?? `HTTP ${res.status}`);
      setR(j);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wallet]);

  const t = r?.totals;
  const rows = r ? [...r.rows].sort((a, b) => b.ts - a.ts) : [];
  // Totals and medians come from code over the rows, never from a model.
  const costVal = (row: ExecutionRow, label: string) => row.values.find((v) => v.label === label) ?? null;

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <Link href="/" className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-text">
          <ArrowLeft size={14} /> Desk
        </Link>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">What your swaps cost</h1>
            <p className="mt-1 max-w-2xl text-sm text-muted">
              The largest swaps {shortAddr(wallet)} made in long-tail tokens over the last 30 days, each set against what everyone else paid in the same pool that minute. The gap is
              what slippage, fees and timing cost you.
            </p>
          </div>
          <button className="btn" onClick={() => void load()} disabled={loading}>
            {loading ? <Spinner size={14} /> : <RefreshCw size={14} />} Refresh
          </button>
        </div>
      </div>

      {error ? <Banner tone="bad" title="Could not build the report">{error}</Banner> : null}
      {r?.truncated ? (
        <Banner tone="info" title="A busy wallet">
          Its latest {formatValue(r.tradesRead, "count")} trades only reach back to {utc(r.from)}, so this report covers {utc(r.from)} to {utc(r.to)}, not the full 30 days.
        </Banner>
      ) : null}
      {loading && !r ? (
        <div className="card flex items-center gap-3 p-6 text-sm text-muted">
          <Spinner /> Reading the wallet&apos;s trades from Coingecko and pricing each one against its pool. This takes about ten seconds.
        </div>
      ) : null}

      {r && t ? (
        t.swaps === 0 ? (
          <div className="card">
            <EmptyState icon={<ListOrdered size={20} />} title="No long-tail swaps in the last 30 days">
              Coingecko has no DEX trades for this wallet in a token other than SOL or a stablecoin.
            </EmptyState>
          </div>
        ) : (
          <>
            <section className={`grid gap-3 sm:grid-cols-2 ${t.taxUsd > 0 ? "lg:grid-cols-5" : "lg:grid-cols-4"}`}>
              <Kpi label="Swaps checked" hint={`${t.priced} priced${r.notChecked ? `; the largest of ${formatValue(t.swaps + r.notChecked, "count")} swaps` : ""}`}>
                {formatValue(t.swaps, "count")}
              </Kpi>
              <Kpi label="Volume" hint="USD value of the priced swaps">
                {formatValue(t.volumeUsd, "usd")}
              </Kpi>
              <Kpi label="Cost against the market" tone={t.costUsd > 0 ? "bad" : "good"} hint={t.costUsd > 0 ? "lost to slippage, fees and timing" : "you beat the other trades on net"}>
                {formatValue(t.costUsd, "usd")}
              </Kpi>
              {t.taxUsd > 0 ? (
                <Kpi label="Transfer tax" tone="warn" hint="charged by the tokens themselves, apart from execution">
                  {formatValue(t.taxUsd, "usd")}
                </Kpi>
              ) : null}
              <Kpi label="Median swap" tone={(t.medianCostBps ?? 0) > 50 ? "bad" : (t.medianCostBps ?? 0) > 0 ? "warn" : "good"} hint="half the swaps cost more than this">
                {t.medianCostBps === null ? "n/a" : formatValue(t.medianCostBps, "bps")}
              </Kpi>
            </section>

            {t.worst ? (
              <Banner tone="warn" title={`Your most expensive swap: ${t.worst.symbol}, ${formatValue(t.worst.costUsd, "usd")} (${formatValue(t.worst.costBps, "bps")})`}>
                It filled further from the other trades in its pool than any other swap here.{" "}
                <a className="underline" href={solscan(t.worst.txHash)} target="_blank" rel="noreferrer">
                  See it on Solscan
                </a>
                . Steward splits exits like this into sales sized to the pool and its busiest hours.
              </Banner>
            ) : null}

            <Panel title="Cost of each swap" icon={<Gauge size={13} />} right={<span className="font-mono text-[0.65rem] uppercase tracking-wider text-faint">bps against same-minute VWAP</span>} bodyClass="p-4 sm:p-5">
              <SwapCostChart swaps={r.rows.map((x) => ({ ts: x.ts * 1000, costBps: x.costBps, costUsd: x.costUsd, symbol: x.symbol, side: x.side, volumeUsd: x.volumeUsd }))} />
            </Panel>

            <div className="grid gap-6 lg:grid-cols-[1fr_1.6fr]">
              <Panel title="Where it leaked" icon={<Layers size={13} />} bodyClass="divide-y divide-line">
                {r.byToken.map((k) => (
                  <div key={k.mint} className="flex items-center gap-3 px-4 py-3">
                    <TokenAvatar symbol={k.symbol} mint={k.mint} size={32} />
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold">{k.symbol}</div>
                      <div className="text-xs text-muted num">
                        {k.swaps} swaps · {formatValue(k.volumeUsd, "usd")}
                      </div>
                    </div>
                    <div className="text-right num">
                      <div className={`font-semibold ${costTone(k.costBps)}`}>{formatValue(k.costUsd, "usd")}</div>
                      <div className="text-xs text-muted">{formatValue(k.costBps, "bps")}</div>
                      {k.taxUsd > 0 ? <div className="text-xs text-warn">+{formatValue(k.taxUsd, "usd")} tax</div> : null}
                    </div>
                  </div>
                ))}
              </Panel>

              <Panel title="Every swap" icon={<ListOrdered size={13} />} bodyClass="overflow-x-auto">
                <table className="w-full min-w-[640px] text-sm">
                  <thead>
                    <tr className="border-b border-line text-left text-[0.7rem] uppercase tracking-wider text-faint">
                      <th className="px-4 py-2 font-medium">When</th>
                      <th className="px-2 py-2 font-medium">Swap</th>
                      <th className="px-2 py-2 text-right font-medium">Your price</th>
                      <th className="px-2 py-2 text-right font-medium">Market</th>
                      <th className="px-2 py-2 text-right font-medium">Cost</th>
                      <th className="px-4 py-2 text-right font-medium">Tx</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((x) => (
                      <tr key={x.txHash + x.pool} className="border-b border-line last:border-0">
                        <td className="whitespace-nowrap px-4 py-2 text-xs text-muted num">{utc(new Date(x.ts * 1000).toISOString()).slice(5)}</td>
                        <td className="px-2 py-2">
                          <Badge tone={x.side === "sell" ? "warn" : "accent"}>{x.side}</Badge> <span className="font-medium">{x.symbol}</span>{" "}
                          <span className="text-xs text-muted num">{formatValue(x.volumeUsd, "usd")}</span>
                        </td>
                        <td className="px-2 py-2 text-right num">
                          <Val v={costVal(x, `${x.symbol} ${x.side} price`)} />
                        </td>
                        <td className="px-2 py-2 text-right num">
                          <Val v={x.values[1]} />
                          <div className="text-[0.65rem] text-faint">{x.tradeCount} trades</div>
                        </td>
                        <td className={`px-2 py-2 text-right num ${costTone(x.costBps)}`}>
                          <Val v={costVal(x, "Cost against the market")} />
                          <div className="text-[0.7rem]">
                            <Val v={costVal(x, "Cost in dollars")} />
                          </div>
                        </td>
                        <td className="px-4 py-2 text-right">
                          <a href={solscan(x.txHash)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-xs text-accent-text hover:underline">
                            {x.txHash.slice(0, 6)} <ArrowUpRight size={11} />
                          </a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Panel>
            </div>

            {r.unpriced.length ? (
              <Panel title={`Not priced (${r.unpriced.length})`} icon={<ListOrdered size={13} />} bodyClass="p-4 text-sm text-muted">
                These swaps had no other trades in their pool within fifteen minutes, so there is no market price to hold them against. They are left out of the totals, not guessed:{" "}
                {r.unpriced.map((u, i) => (
                  <span key={u.txHash + u.pool}>
                    {i ? ", " : ""}
                    <a className="underline" href={solscan(u.txHash)} target="_blank" rel="noreferrer">
                      {u.side} {u.symbol}
                    </a>
                  </span>
                ))}
                .
              </Panel>
            ) : null}

            <section className="card-quiet space-y-2 p-4 text-xs leading-relaxed text-muted">
              <p>
                <b className="text-text">Method.</b> Swaps come from Coingecko&apos;s wallet trades endpoint for {utc(r.from).slice(0, 10)} to {utc(r.to).slice(0, 10)}. Up to the 50 largest by USD value are
                checked, leaving out trades Coingecko flags as anomalous and the last three minutes, which Coingecko may not have indexed in full. For each swap in a token other than SOL or a stablecoin, the market price is the volume-weighted price of
                every other wallet&apos;s trades in the same pool from two minutes before to one minute after it, from the pool trades endpoint, widened to fifteen minutes
                when that is empty. A sell under that price or a buy over it is a cost. Multi-hop routes show up as one row per pool. Built {utc(r.builtAt)}.
              </p>
              <p>Hover any underlined figure for its source. <CgCredit /></p>
            </section>
          </>
        )
      ) : null}
    </div>
  );
}
