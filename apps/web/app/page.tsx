import Link from "next/link";
import { headers } from "next/headers";
import { ArrowRight, ArrowUpRight, BarChart3, ChefHat, FileSearch, FlaskConical, Gauge, LineChart, ListChecks, Plug, Scale, ShieldCheck, Zap } from "lucide-react";
import results from "@/data/results.json";
import { TOOLS } from "@/lib/mcp";
import { getReport, listRuns, recentActivity, recentReports } from "@steward/engine";
import { loadConfig } from "@steward/adapters";
import { ActivityFeed } from "@/components/activity-feed";
import { ConnectForm } from "@/components/connect-form";
import { PoolPayChart } from "@/components/charts";
import { AgentPipeline, LedDot, Panel } from "@/components/desk";
import { Val } from "@/components/val";
import { ago } from "@/components/labels";
import { Banner, plural, shortAddr } from "@/components/ui";
import { KitchenView } from "@/components/kitchen/kitchen-view";
import { sampleRuns } from "@/lib/sample-runs";

export const dynamic = "force-dynamic";

const FLOW = [
  { n: "01", title: "Scan", Icon: FileSearch, line: "See what your bag really sells for.", facts: ["Jupiter quotes at your size", "Days to a clean exit", "Who is leaving first"] },
  { n: "02", title: "Plan", Icon: ListChecks, line: "Say it like a trader. Steward does the math.", facts: ["Rules in plain words", "Sells in the busy hours", "Capped by impact and volume"] },
  { n: "03", title: "Guard", Icon: ShieldCheck, line: "Eight checks stand between you and a bad fill.", facts: ["Kill switch", "Price floor", "LP pull alarm", "Holder alarm"] },
  { n: "04", title: "Fill", Icon: Gauge, line: "Paper first. Your key, your call.", facts: ["Paper by default", "Phantom signs live sales", "Scored against the pool"] },
];

const REPO = "https://github.com/sailenceresw/steward#kill-test";

export default async function Home() {
  const heroRun = sampleRuns()[0];
  const cfg = loadConfig();
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const MCP_URL = `${host.startsWith("localhost") ? "http" : "https"}://${host}/api/mcp`;
  const [allReports, runs, activity] = cfg.coingeckoApiKey
    ? await Promise.all([recentReports(30).catch(() => []), listRuns(6).catch(() => []), recentActivity(12).catch(() => [])])
    : [[], [], []];
  const reports = allReports.slice(0, 6);
  // A stored report with a few tokens opens instantly, so a first visit does not wait on quotes.
  const sample = allReports.find((r) => (r.holdings ?? 0) >= 3);
  const crushed = results.rows.filter((r) => r.sellAll.totalUsd < results.params.positionUsd / 2).length;
  // The sample wallet's token with the widest gap between chart price and what the pool pays.
  const chartFrom = sample ?? allReports[0] ?? null;
  const sampleReport = chartFrom ? await getReport(chartFrom.scanId).catch(() => null) : null;
  const thinnest =
    sampleReport?.holdings
      .filter((x) => x.curve && x.curve.points.length >= 2 && typeof x.values.haircut.value === "number")
      .sort((a, b) => (b.values.haircut.value as number) - (a.values.haircut.value as number))[0] ?? null;
  return (
    <div className="space-y-6">
      <section className="grid items-start gap-6 lg:grid-cols-[1.15fr_1fr] lg:gap-10">
        <div className="rise space-y-6 pt-1">
          <div className="flex flex-wrap items-center gap-3 font-mono text-[0.68rem] uppercase tracking-[0.14em] text-faint">
            <span className="flex items-center gap-2 text-accent-text">
              <LedDot tone="accent" pulse /> Exit desk
            </span>
            <span>Solana long tail</span>
            <span>Sell side only</span>
          </div>
          <h1 className="text-balance text-4xl font-semibold leading-[1.04] tracking-tight sm:text-[3.2rem]">
            Your bag has a price tag.
            <br />
            <span className="text-gradient">The pool has another.</span>
          </h1>
          <p className="max-w-xl text-base leading-relaxed text-muted">
            Steward reads the pool, not the chart. It shows what your long-tail tokens <span className="text-text">really</span> sell for, how long a clean exit takes and
            whether the big holders are already heading for the door. Then it gets you out in small, guarded sales instead of one swap that eats the price.
          </p>
          <ol className="grid gap-3 sm:grid-cols-2">
            {FLOW.map((s) => (
              <li key={s.n} className="card card-hover group relative overflow-hidden p-4">
                <div className="flex items-center gap-3">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-line bg-panel-2 text-accent-text transition-colors group-hover:border-[color-mix(in_srgb,var(--accent)_45%,var(--line))]">
                    <s.Icon size={17} />
                  </span>
                  <div className="min-w-0">
                    <div className="font-mono text-[0.62rem] uppercase tracking-[0.14em] text-faint">
                      {s.n} · {s.title}
                    </div>
                    <div className="text-[0.95rem] font-semibold leading-snug tracking-tight">{s.line}</div>
                  </div>
                </div>
                <ul className="mt-3 flex flex-wrap gap-1.5">
                  {s.facts.map((f) => (
                    <li key={f} className="chip border border-line bg-panel-2 text-[0.68rem] font-medium text-muted">
                      {f}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        </div>
        <div className="rise space-y-3" style={{ animationDelay: "60ms" }}>
          {!cfg.coingeckoApiKey ? (
            <Banner tone="bad" title="Coingecko key missing">
              Copy .env.example to .env at the repo root and set COINGECKO_API_KEY.
            </Banner>
          ) : null}
          <ConnectForm />
          {sample ? (
            <Link href={`/report/${sample.scanId}`} className="card card-hover group flex items-center justify-between gap-3 px-4 py-3">
              <span className="flex items-center gap-3">
                <span className="grid h-8 w-8 place-items-center rounded-md border border-line bg-panel-2 text-warn">
                  <Zap size={15} />
                </span>
                <span>
                  <span className="block text-sm font-semibold">No wallet handy? See a real one</span>
                  <span className="block text-xs text-muted">
                    Opens instantly. A stored report for {shortAddr(sample.wallet)}
                    {sample.holdings !== null ? <> with {plural(sample.holdings, "token")}</> : null}.
                  </span>
                </span>
              </span>
              <ArrowRight size={15} className="text-muted transition-transform group-hover:translate-x-0.5" />
            </Link>
          ) : null}
        </div>
      </section>

      <Panel
        title="Watch an exit go through the kitchen"
        icon={<ChefHat size={13} />}
        right={
          <Link href="/about#kitchen" className="inline-flex items-center gap-1 font-mono text-[0.65rem] uppercase tracking-wider text-accent-text hover:underline">
            Watch a real exit <ArrowUpRight size={11} />
          </Link>
        }
        bodyClass="grid gap-4 p-4 sm:p-5 lg:grid-cols-[1fr_2.2fr] lg:items-center"
      >
        <div className="space-y-2 text-sm text-muted">
          <p>
            A sale moves through Steward like an order through a kitchen: the rule is the order, the plan splits it into portions, eight stations check each one, the grill fills it on
            Jupiter, and the quality check scores it against the pool.
          </p>
          <p className="text-xs text-faint">This is a real paper exit of {heroRun.steps[1]?.lines[0]?.split(":")[0] ?? "a token"} recorded on 5 December 2026 with live Coingecko and Jupiter data, played from its event log.</p>
          <Link href="/about#kitchen" className="btn btn-sm">
            Watch a real exit <ArrowRight size={14} />
          </Link>
        </div>
        <KitchenView steps={heroRun.steps} autoplay loop controls={false} height={230} load3d="interaction" />
      </Panel>

      {thinnest && chartFrom ? (
        <Panel
          title={`The gap, drawn: ${thinnest.symbol} in a real wallet`}
          icon={<LineChart size={13} />}
          right={
            <Link href={`/report/${chartFrom.scanId}#h-${thinnest.mint}`} className="inline-flex items-center gap-1 font-mono text-[0.65rem] uppercase tracking-wider text-accent-text hover:underline">
              Open the report <ArrowUpRight size={11} />
            </Link>
          }
          bodyClass="grid gap-4 p-4 sm:p-5 lg:grid-cols-[1fr_2fr] lg:items-center"
        >
          <div className="space-y-2 text-sm leading-relaxed text-muted">
            <p>
              The dashed line is the Coingecko chart price, <Val v={thinnest.values.price} />. The blue line is what Jupiter would actually pay per token as one sale grows
              to the whole position.
            </p>
            <p>
              Selling all of it at once comes back <Val v={thinnest.values.haircut} /> short of the chart. Steward keeps each sale small enough to stay at the left of the
              chart, where the gap is thin, and sells in the hours the pool trades most.
            </p>
          </div>
          <PoolPayChart
            points={thinnest.curve!.points}
            chartPriceUsd={thinnest.values.price.value}
            positionTokens={thinnest.values.balance.value}
            capSharePct={
              thinnest.values.impactCapUsd.value !== null && thinnest.values.marked.value > 0 ? (100 * thinnest.values.impactCapUsd.value) / thinnest.values.marked.value : null
            }
          />
        </Panel>
      ) : null}

      <section className="grid gap-6 lg:grid-cols-[1fr_1.15fr]">
        <Panel
          title="Why one quote misleads"
          icon={<Scale size={13} />}
          right={
            <a href={REPO} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-mono text-[0.65rem] uppercase tracking-wider text-accent-text hover:underline">
              Kill test <ArrowUpRight size={11} />
            </a>
          }
          bodyClass="p-4 sm:p-5"
        >
          <p className="text-sm leading-relaxed text-muted">
            We ranked 20 Solana tokens twice: once by Jupiter price impact alone, once by Steward&apos;s exit score, which adds days to exit and the holder race.
          </p>
          <div className="mt-4 grid grid-cols-3 gap-px overflow-hidden rounded-lg border border-line bg-line text-center">
            <div className="bg-panel-2 px-2 py-3">
              <div className="num text-2xl font-semibold text-warn">17/20</div>
              <div className="mt-0.5 text-[0.68rem] text-muted">ranked differently</div>
            </div>
            <div className="bg-panel-2 px-2 py-3">
              <div className="num text-2xl font-semibold">14/14</div>
              <div className="mt-0.5 text-[0.68rem] text-muted">live pools with days to exit</div>
            </div>
            <div className="bg-panel-2 px-2 py-3">
              <div className="num text-2xl font-semibold">16/20</div>
              <div className="mt-0.5 text-[0.68rem] text-muted">with holder and trade data</div>
            </div>
          </div>
          <div className="mt-4 rounded-lg border border-line bg-panel-2 p-3.5">
            <div className="flex items-center justify-between gap-3 font-mono text-xs">
              <span className="font-semibold text-text">PORTAL</span>
              <span className="flex items-center gap-2">
                <span className="rounded bg-good-soft px-1.5 py-0.5 text-good">#1 by Jupiter impact</span>
                <ArrowRight size={12} className="text-faint" />
                <span className="rounded bg-bad-soft px-1.5 py-0.5 text-bad">#13 by Steward</span>
              </span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-muted">
              Its quotes showed almost no impact, yet its pools had no volume in the last 24 hours. There is no clean way out at any size, and a single quote cannot tell
              you that.
            </p>
          </div>
          <p className="mt-3 font-mono text-[0.65rem] text-faint">Kill test run on 2 December 2026 with Coingecko and Jupiter data.</p>
        </Panel>
        <ActivityFeed items={activity} />
      </section>

      <AgentPipeline claude={!!cfg.ai} model={cfg.ai?.model ?? cfg.model} />

      <Panel title="Use the desk from your own agent" icon={<Plug size={13} />} right={<span className="font-mono text-[0.65rem] uppercase tracking-wider text-faint">MCP · read only</span>} bodyClass="grid gap-4 p-4 sm:p-5 lg:grid-cols-[1fr_1.2fr] lg:items-center">
        <p className="text-sm leading-relaxed text-muted">
          Steward is also an MCP server. Claude, Cursor or any MCP client can build exit reports, preview a plan from a sentence and follow a run, with every figure&apos;s
          source attached. The public endpoint cannot start a run or move funds.
        </p>
        <div className="space-y-2">
          <code className="block overflow-x-auto whitespace-nowrap rounded-md border border-line bg-panel-2 px-3 py-2.5 font-mono text-[0.75rem] text-text">
            claude mcp add --transport http steward {MCP_URL}
          </code>
          <p className="font-mono text-[0.65rem] text-faint">Tools: {TOOLS.map((t) => t.name).join(" · ")}</p>
        </div>
      </Panel>

      <section className="grid gap-6 md:grid-cols-2">
        <Panel title="Recent exit reports" icon={<FileSearch size={13} />}>
          {reports.length === 0 ? (
            <p className="px-4 py-6 text-sm text-muted">No reports yet. Check a wallet above to make the first one.</p>
          ) : (
            <ul className="divide-y divide-line">
              {reports.map((r) => (
                <li key={r.scanId}>
                  <Link href={`/report/${r.scanId}`} className="group flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-panel-2">
                    <span className="flex items-center gap-3">
                      <span className="num text-sm">{shortAddr(r.wallet)}</span>
                      {r.holdings !== null ? <span className="text-xs text-muted">{plural(r.holdings, "holding")}</span> : null}
                    </span>
                    <span className="flex items-center gap-2 font-mono text-[0.7rem] text-faint">
                      {ago(r.builtAt)}
                      <ArrowRight size={13} className="transition-transform group-hover:translate-x-0.5" />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel
          title="Recent exit runs"
          icon={<ListChecks size={13} />}
          right={
            <Link href="/runs" className="font-mono text-[0.65rem] uppercase tracking-wider text-accent-text hover:underline">
              All runs
            </Link>
          }
        >
          {runs.length === 0 ? (
            <p className="px-4 py-6 text-sm text-muted">No runs yet. Plan an exit from a report to start one.</p>
          ) : (
            <ul className="divide-y divide-line">
              {runs.map((r) => (
                <li key={r.runId}>
                  <Link href={`/run/${r.runId}`} className="group flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-panel-2">
                    <span className="flex items-center gap-2.5">
                      <LedDot tone={r.finished ? "off" : "good"} pulse={!r.finished} />
                      <span className="font-mono text-sm font-semibold">{r.symbol}</span>
                      <span className="text-xs text-muted">
                        {r.finished ? "finished" : "open"} · {plural(r.tranches, "sale")}
                      </span>
                    </span>
                    <span className="flex items-center gap-2 font-mono text-[0.7rem] text-faint">
                      {ago(r.createdAt)}
                      <ArrowRight size={13} className="transition-transform group-hover:translate-x-0.5" />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </section>

      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      <Link href="/results" className="card card-hover group flex items-center justify-between gap-4 p-4 sm:p-5">
        <span className="flex items-center gap-3">
          <span className="grid h-9 w-9 place-items-center rounded-md border border-line bg-panel-2 text-bad">
            <BarChart3 size={16} />
          </span>
          <span>
            <span className="block text-sm font-semibold">
              One swap would have lost over half in {crushed} of {results.rows.length} tokens
            </span>
            <span className="block text-xs text-muted">Backtest of a ${Math.round(results.params.positionUsd).toLocaleString("en-US")} bag: one swap, the Steward plan, Naive DCA and holding.</span>
          </span>
        </span>
        <ArrowRight size={16} className="text-muted transition-transform group-hover:translate-x-0.5" />
      </Link>
      <Link href="/backtest" className="card card-hover group flex items-center justify-between gap-4 p-4 sm:p-5">
        <span className="flex items-center gap-3">
          <span className="grid h-9 w-9 place-items-center rounded-md border border-line bg-panel-2 text-accent">
            <FlaskConical size={16} />
          </span>
          <span>
            <span className="block text-sm font-semibold">Backtest a token</span>
            <span className="block text-xs text-muted">Replay the last weeks: sell everything at once, follow the plan, sell in equal hourly slices, or hold. Labelled as estimates.</span>
          </span>
        </span>
        <ArrowRight size={16} className="text-muted transition-transform group-hover:translate-x-0.5" />
      </Link>
      {chartFrom ? (
        <Link href={`/execution/${chartFrom.wallet}`} className="card card-hover group flex items-center justify-between gap-4 p-4 sm:p-5">
          <span className="flex items-center gap-3">
            <span className="grid h-9 w-9 place-items-center rounded-md border border-line bg-panel-2 text-warn">
              <Gauge size={16} />
            </span>
            <span>
              <span className="block text-sm font-semibold">What did past swaps cost?</span>
              <span className="block text-xs text-muted">Every swap a wallet made in 30 days, held against the same pool that minute. Opens on {shortAddr(chartFrom.wallet)}.</span>
            </span>
          </span>
          <ArrowRight size={16} className="text-muted transition-transform group-hover:translate-x-0.5" />
        </Link>
      ) : null}
      </section>
    </div>
  );
}
