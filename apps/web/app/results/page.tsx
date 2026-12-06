import { Fragment } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, FlaskConical, Scale, ShieldAlert, Target } from "lucide-react";
import { formatValue, type GroundedNote, type Sourced } from "@steward/core";
import raw from "@/data/results.json";
import launchData from "@/data/launch-study.json";
import type { LaunchStudy } from "@steward/engine";
import { LedDot, Panel } from "@/components/desk";
import { Badge, TokenAvatar } from "@/components/ui";
import { CgCredit } from "@/components/cg-credit";
import { Grounded, Val } from "@/components/val";

export const metadata: Metadata = { title: "Results" };

// A JSON import widens literal fields such as the provider to plain strings, so the stored values
// are typed back to what the results script wrote.
type RawRow = (typeof raw.rows)[number];
type Row = Omit<RawRow, "naive" | "vsNaive"> & { naive: Omit<RawRow["naive"], "kept"> & { kept: Sourced<number> }; vsNaive: GroundedNote };
const data = raw as unknown as Omit<typeof raw, "rows" | "vsNaive"> & { rows: Row[]; vsNaive: Record<"stewardAhead" | "naiveAhead" | "close", Sourced<number>> };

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
          sell into a pool that cannot take the size, and says how long a clean exit needs. Each row also has Naive DCA: the same bag sold in equal hourly slices to the
          deadline, whatever the volume, depth or impact, with a note on why Steward beat it or did not.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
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
            <Scale size={14} className="text-accent" /> Against Naive DCA
          </div>
          <div className="mt-2 text-3xl font-semibold">
            <Val v={data.vsNaive.stewardAhead} /> <span className="text-base font-normal text-muted">to</span> <Val v={data.vsNaive.naiveAhead} />
          </div>
          <p className="mt-1 text-xs text-muted">
            tokens where the Steward plan came out ahead, and where Naive DCA did. <Val v={data.vsNaive.close} /> landed close to each other. The note under
            each row says why.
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
          <table className="table min-w-[900px] num">
            <thead>
              <tr>
                <th>Token</th>
                <th>Market cap</th>
                <th className="!text-right">One swap</th>
                <th className="!text-right">Plan sold</th>
                <th className="!text-right">Plan total</th>
                <th className="!text-right" title="The bag sold in equal hourly slices to the deadline, whatever the volume, depth or impact">
                  Naive DCA
                </th>
                <th className="!text-right">Hold</th>
                <th>What happened</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const one = kept(r.sellAll.totalUsd);
                const sold = soldShare(r);
                return (
                  <Fragment key={r.mint}>
                  <tr className="[&>td]:border-b-0">
                    <td>
                      <span className="flex items-center gap-2.5">
                        <TokenAvatar symbol={r.symbol} mint={r.mint} size={24} />
                        <span className="font-semibold">{r.symbol}</span>
                      </span>
                    </td>
                    <td className="text-muted">{r.band === "dead" ? "fell 70%+ in 30d" : r.band}</td>
                    <td className={`text-right ${one < 50 ? "text-bad" : one < 95 ? "text-warn" : ""}`}>
                      {formatValue(one, "pct")}
                      {r.sellAll.quoted ? null : (
                        <sup className="ml-0.5 text-faint" title="Jupiter would not quote the full size">
                          *
                        </sup>
                      )}
                    </td>
                    <td className="text-right">{formatValue(sold * 100, "pct")}</td>
                    <td className="text-right">{formatValue(kept(r.plan.totalUsd), "pct")}</td>
                    <td className="text-right">
                      <Val v={r.naive.kept} />
                    </td>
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
                  <tr>
                    <td colSpan={8} className="!pt-0 font-sans text-xs leading-relaxed text-muted">
                      <Grounded text={r.vsNaive.text} values={r.vsNaive.values} />
                    </td>
                  </tr>
                  </Fragment>
                );
              })}
            </tbody>
          </table>
          <CgCredit className="mt-2" />
        </div>
        <div className="space-y-1.5 border-t border-line px-4 py-3 text-[0.72rem] leading-relaxed text-faint">
          <p>
            One swap: what selling the whole bag at the start would have returned. Plan total: what the plan sold for, plus anything it did not sell valued at the last price,
            the same way Hold is valued. When the plan refused to dump, most of its total is unsold tokens, so it tracks Hold.
          </p>
          {rows.some((r) => !r.sellAll.quoted) ? (
            <p>
              * Jupiter would not quote the full size, so the one-swap figure is extrapolated from the largest quote it gave and capped at a total loss. Read it as &quot;the pool
              could not take this sale&quot;, not as an exact loss.
            </p>
          ) : null}
          <p>
            Naive DCA: the same bag split into equal hourly sales from the start to the deadline, each sold whatever the hour&apos;s volume, the pool depth or the impact, and
            priced the same way as the plan. The backtest charges impact from the quote curve and pool depth only, so a slice that is most of a quiet hour&apos;s trading costs
            no extra here. That flatters Naive DCA in thin hours.
          </p>
          <p>
            Estimates. Past pool depth is scaled from liquidity events where CoinGecko tracks them and assumed constant otherwise. {data.skipped.length} sampled tokens had too little
            history or no pool and are left out.
          </p>
        </div>
      </Panel>

      <LaunchStudySection study={launchData as unknown as LaunchStudy} />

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

const hoursText = (h: number | null) => (h === null ? "still open" : h === 0 ? "never" : h < 48 ? `${Math.round(h)} h` : `${(h / 24).toFixed(1)} days`);

/** How fast the clean exit closed on new StonkFun launches. Empty until `pnpm launch-study` has run. */
function LaunchStudySection({ study }: { study: LaunchStudy }) {
  const s = study.summary;
  const p = study.params;
  if (!study.generatedAt || s.tokens === 0)
    return (
      <Panel title="New launches: how fast the exit closes">
        <p className="text-sm text-muted">
          This study follows graduated StonkFun launches through their Coingecko pool candles. Run <code className="num">pnpm launch-study</code> to fill it in.
        </p>
      </Panel>
    );
  const closed = s.tokens - s.stillOpen;
  return (
    <Panel title="New launches: how fast the exit closes">
      <div className="space-y-4 text-sm">
        <p className="max-w-3xl leading-relaxed text-muted">
          We followed {s.tokens} tokens that launched on StonkFun in the last {p.days} days and graduated to a pool ({study.cohort} did in that time). For each hour we asked: could a{" "}
          {formatValue(p.positionUsd, "usd")} position be sold within {p.windowHours} hours at {formatValue(p.participationPct, "pct")} of the pool&apos;s volume? The exit closes at the
          last hour the answer was yes. StonkFun gives the list of launches; every number comes from Coingecko pool candles.
        </p>
        <div className="grid gap-4 md:grid-cols-4">
          <div className="card p-4">
            <div className="num text-2xl font-semibold text-bad">{s.closedWithin.h24}/{s.tokens}</div>
            <p className="mt-1 text-xs text-muted">closed within a day of launch{s.neverOpen ? `, ${s.neverOpen} of them never open at all` : ""}</p>
          </div>
          <div className="card p-4">
            <div className="num text-2xl font-semibold">{s.closedWithin.d7}/{s.tokens}</div>
            <p className="mt-1 text-xs text-muted">closed within a week</p>
          </div>
          <div className="card p-4">
            <div className="num text-2xl font-semibold">{hoursText(s.medianHoursOpen)}</div>
            <p className="mt-1 text-xs text-muted">median time open, over the {closed} that closed</p>
          </div>
          <div className="card p-4">
            <div className="num text-2xl font-semibold">{s.medianDrawdownPct === null ? "n/a" : formatValue(s.medianDrawdownPct, "pct")}</div>
            <p className="mt-1 text-xs text-muted">median price now against its peak</p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-xs">
            <thead className="text-faint">
              <tr>
                <th className="py-1.5 pr-3 font-medium">Token</th>
                <th className="py-1.5 pr-3 font-medium">Launched</th>
                <th className="py-1.5 pr-3 font-medium">Paired with</th>
                <th className="py-1.5 pr-3 font-medium">Peak after</th>
                <th className="py-1.5 pr-3 font-medium">Exit open for</th>
                <th className="py-1.5 font-medium">Now vs peak</th>
              </tr>
            </thead>
            <tbody className="num">
              {study.rows.map((r) => (
                <tr key={r.mint} className="border-t border-line">
                  <td className="py-1.5 pr-3 font-sans font-medium">{r.symbol}</td>
                  <td className="py-1.5 pr-3">{r.createdAt.slice(0, 10)}</td>
                  <td className="py-1.5 pr-3">{r.quote ?? "n/a"}</td>
                  <td className="py-1.5 pr-3">{hoursText(r.window.hoursToPeak || 0.5)}</td>
                  <td className={`py-1.5 pr-3 ${r.window.stillOpen ? "text-good" : r.window.hoursOpen !== null && r.window.hoursOpen <= 24 ? "text-bad" : ""}`}>{hoursText(r.window.hoursOpen)}</td>
                  <td className="py-1.5">{formatValue(r.window.drawdownPct, "pct")}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <CgCredit className="mt-2" />
        </div>
        <p className="text-xs text-faint">
          Generated {study.generatedAt.slice(0, 10)}. Volume-based estimate: it does not model price impact inside the hour. Rerun with <code className="num">pnpm launch-study</code>.
        </p>
      </div>
    </Panel>
  );
}
