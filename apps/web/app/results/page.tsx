import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, FlaskConical, ShieldAlert, Target } from "lucide-react";
import { formatValue } from "@steward/core";
import data from "@/data/results.json";
import { LedDot, Panel } from "@/components/desk";
import { Badge, TokenAvatar } from "@/components/ui";

export const metadata: Metadata = { title: "Results" };

type Row = (typeof data.rows)[number];

/** A plan that sold almost all of the position counts as a finished exit. */
const FINISHED_AT = 0.9;

const soldShare = (r: Row) => (r.positionTokens > 0 ? 1 - r.plan.unsoldTokens / r.positionTokens : 0);
/** Whole dollars for the bag size in headlines. */
const usd0 = (v: number) => `$${Math.round(v).toLocaleString("en-US")}`;
const kept = (usd: number) => (100 * usd) / data.params.positionUsd;
const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export default function ResultsPage() {
  const rows = [...data.rows].sort((a, b) => a.sellAll.totalUsd - b.sellAll.totalUsd);
  const crushed = rows.filter((r) => kept(r.sellAll.totalUsd) < 50);
  const finished = rows.filter((r) => soldShare(r) >= FINISHED_AT);
  const crushLoss = median(crushed.map((r) => 100 - kept(r.sellAll.totalUsd)));
  const finishedEdge = median(finished.map((r) => r.plan.vsSellAllBps / 100));
  const p = data.params;
  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-3 font-mono text-[0.68rem] uppercase tracking-[0.14em] text-faint">
          <span className="flex items-center gap-2 text-accent-text">
            <LedDot tone="accent" /> Backtest results
          </span>
          <span>{rows.length} Solana tokens</span>
          <span>Estimates</span>
        </div>
        <h1 className="max-w-3xl text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">
          Dumping a {usd0(p.positionUsd)} bag at once would have wiped out most of it in {crushed.length} of {rows.length} tokens.
        </h1>
        <p className="max-w-3xl text-sm leading-relaxed text-muted">
          We replayed the last week for {rows.length} long-tail Solana tokens: sell everything in one swap, follow the Steward plan ({formatValue(p.maxImpactBps / 100, "pct")}{" "}
          max impact, {formatValue(p.maxParticipationPct, "pct")} of hourly volume, {p.deadlineHours} hours), or hold. Steward does not promise a better price. It refuses to
          sell into a pool that cannot take the size, and says how long a clean exit needs.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <div className="card p-5">
          <div className="flex items-center gap-2 text-xs font-medium text-muted">
            <ShieldAlert size={14} className="text-bad" /> Thin pools
          </div>
          <div className="num mt-2 text-3xl font-semibold text-bad">
            {crushed.length}/{rows.length}
          </div>
          <p className="mt-1 text-xs text-muted">tokens where one swap would have lost more than half. Median loss {formatValue(crushLoss, "pct")}.</p>
        </div>
        <div className="card p-5">
          <div className="flex items-center gap-2 text-xs font-medium text-muted">
            <Target size={14} className="text-good" /> Deep enough to finish
          </div>
          <div className="num mt-2 text-3xl font-semibold">
            {finished.length}/{rows.length}
          </div>
          <p className="mt-1 text-xs text-muted">
            tokens where the plan sold at least {formatValue(FINISHED_AT * 100, "pct")} in {p.deadlineHours} hours. Median result vs one swap {finishedEdge >= 0 ? "+" : ""}
            {formatValue(finishedEdge, "pct")}.
          </p>
        </div>
        <div className="card p-5">
          <div className="flex items-center gap-2 text-xs font-medium text-muted">
            <FlaskConical size={14} className="text-accent" /> Reproduce it
          </div>
          <div className="num mt-2 rounded-md border border-line bg-panel-2 px-3 py-2 text-sm">pnpm results</div>
          <p className="mt-2 text-xs text-muted">Run on {data.generatedAt.slice(0, 10)}. CoinGecko hourly candles and today&apos;s Jupiter curve; the method is on the Method page.</p>
        </div>
      </div>

      <Panel title="Every token" icon={<FlaskConical size={13} />} right={<span className="font-mono text-[0.65rem] uppercase tracking-wider text-faint">share of {usd0(p.positionUsd)} kept</span>}>
        <div className="overflow-x-auto">
          <table className="table min-w-[820px] num">
            <thead>
              <tr>
                <th>Token</th>
                <th>Market cap</th>
                <th className="!text-right">One swap</th>
                <th className="!text-right">Plan sold</th>
                <th className="!text-right">Plan total</th>
                <th className="!text-right">Hold</th>
                <th>What happened</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const one = kept(r.sellAll.totalUsd);
                const sold = soldShare(r);
                return (
                  <tr key={r.mint}>
                    <td>
                      <span className="flex items-center gap-2.5">
                        <TokenAvatar symbol={r.symbol} mint={r.mint} size={24} />
                        <span className="font-semibold">{r.symbol}</span>
                      </span>
                    </td>
                    <td className="text-muted">{r.band === "dead" ? "fell 70%+ in 30d" : r.band}</td>
                    <td className={`text-right ${one < 50 ? "text-bad" : one < 95 ? "text-warn" : ""}`}>{formatValue(one, "pct")}</td>
                    <td className="text-right">{formatValue(sold * 100, "pct")}</td>
                    <td className="text-right">{formatValue(kept(r.plan.totalUsd), "pct")}</td>
                    <td className="text-right text-muted">{formatValue(kept(r.hold.totalUsd), "pct")}</td>
                    <td>
                      {sold >= FINISHED_AT ? (
                        <Badge tone="good">Exit finished</Badge>
                      ) : one < 50 ? (
                        <Badge tone="bad">Refused to dump</Badge>
                      ) : (
                        <Badge tone="warn">Needs longer</Badge>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="space-y-1.5 border-t border-line px-4 py-3 text-[0.72rem] leading-relaxed text-faint">
          <p>
            One swap: what selling the whole bag at the start would have returned. Plan total: what the plan sold for, plus anything it did not sell valued at the last price,
            the same way Hold is valued. When the plan refused to dump, most of its total is unsold tokens, so it tracks Hold.
          </p>
          <p>
            Estimates. Past pool depth is scaled from liquidity events where CoinGecko tracks them and assumed constant otherwise. {data.skipped.length} sampled tokens had too little
            history or no pool and are left out.
          </p>
        </div>
      </Panel>

      <div className="grid gap-4 md:grid-cols-2">
        <Link href="/backtest" className="card card-hover group flex items-center justify-between gap-3 p-4">
          <span>
            <span className="block text-sm font-semibold">Backtest your own token</span>
            <span className="block text-xs text-muted">Any Solana mint, any size, any limits.</span>
          </span>
          <ArrowRight size={15} className="text-muted transition-transform group-hover:translate-x-0.5" />
        </Link>
        <Link href="/" className="card card-hover group flex items-center justify-between gap-3 p-4">
          <span>
            <span className="block text-sm font-semibold">Check a real wallet</span>
            <span className="block text-xs text-muted">See which of your tokens sit in pools like these.</span>
          </span>
          <ArrowRight size={15} className="text-muted transition-transform group-hover:translate-x-0.5" />
        </Link>
      </div>
    </div>
  );
}
