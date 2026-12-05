"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight, BarChart3, BellRing, Gauge, Layers, ChevronDown, Copy, FlaskConical, Info, Recycle, RefreshCw, Sparkles, TriangleAlert, Users, Wand2 } from "lucide-react";
import { exitScore, formatValue, type ExitReport, type HoldingReport, type Sourced } from "@steward/core";
import { CgCredit } from "./cg-credit";
import { PoolPayChart } from "./charts";
import { Panel } from "./desk";
import { WalletExitPanel } from "./wallet-exit-panel";
import { Badge, Banner, EmptyState, exitVerdict, Kpi, shortAddr, Spinner, Stepper, TokenAvatar } from "./ui";
import { Grounded, Val } from "./val";

type Note = { text: string; severity: "info" | "warn" | "risk"; citedValueIds: string[] };
type Notes = { notes: Note[]; evidence: Sourced<unknown>[]; by: string; toolsUsed: string[]; busy?: boolean; error?: string };

const FLAG_NAMES: Record<string, string> = {
  holder_race: "Holders leaving",
  honeypot: "Honeypot risk",
  mint_authority: "Mint authority",
  freeze_authority: "Freeze authority",
  thin: "Big hit if sold at once",
  no_route: "No route",
  unverified: "Unverified",
};

function HourBars({ hourly, busiest }: { hourly: number[]; busiest: number[] }) {
  const max = Math.max(...hourly, 1);
  const top = new Set(busiest.slice(0, 6));
  return (
    <div>
      <div className="flex h-24 items-end gap-[3px]">
        {hourly.map((v, h) => (
          <div
            key={h}
            title={`${String(h).padStart(2, "0")}:00 UTC · ${formatValue(v, "usd")}`}
            className="flex-1 rounded-t-[3px] transition-opacity hover:opacity-80"
            style={{ height: `${Math.max(3, (v / max) * 100)}%`, background: top.has(h) ? "linear-gradient(180deg, var(--accent-2), var(--accent))" : "var(--panel-3)" }}
          />
        ))}
      </div>
      <div className="mt-1.5 flex justify-between text-[0.65rem] text-faint">
        <span>00:00</span>
        <span>06:00</span>
        <span>12:00</span>
        <span>18:00</span>
        <span>23:00 UTC</span>
      </div>
      <div className="mt-2 flex items-center gap-3 text-[0.7rem] text-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-sm" style={{ background: "var(--accent)" }} /> Busiest hours, where tranches go
        </span>
      </div>
    </div>
  );
}

function ImpactCurve({ h }: { h: HoldingReport }) {
  if (!h.curve) return <p className="text-sm text-muted">Jupiter returned no quotes for this token.</p>;
  const pts = h.curve.points;
  const max = Math.max(...pts.map((p) => p.impactBps), 1);
  return (
    <div className="space-y-2">
      {pts.map((p, i) => (
        <div key={i} className="grid grid-cols-[72px_1fr_64px] items-center gap-2 text-xs num">
          <span className="text-muted">{formatValue(p.tokens, "tokens")}</span>
          <div className="h-2 overflow-hidden rounded-full bg-panel-3">
            <div
              className="h-full rounded-full"
              style={{
                width: `${Math.max(2, (p.impactBps / max) * 100)}%`,
                background: p.impactBps > 500 ? "var(--bad)" : p.impactBps > 150 ? "var(--warn)" : "var(--good)",
              }}
            />
          </div>
          <span className="text-right">{formatValue(p.impactBps / 100, "pct")}</span>
        </div>
      ))}
      <div className="grid grid-cols-[72px_1fr_64px] text-[0.65rem] text-faint">
        <span>Sell size</span>
        <span />
        <span className="text-right">Price impact</span>
      </div>
    </div>
  );
}

function Metric({ label, children, sub }: { label: string; children: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-[0.7rem] font-medium text-faint">{label}</div>
      <div className="mt-0.5 truncate text-[0.95rem] font-semibold num">{children}</div>
      {sub ? <div className="truncate text-[0.7rem] text-muted">{sub}</div> : null}
    </div>
  );
}

function HoldingCard({ h, scanId, open, onToggle, notes, onAnalyst }: { h: HoldingReport; scanId: string; open: boolean; onToggle: () => void; notes?: Notes; onAnalyst: () => void }) {
  const v = h.values;
  const verdict = exitVerdict(v.daysToExit.value as number | null, v.haircut.value as number | null);
  const haircut = v.haircut.value as number | null;
  return (
    <article id={`h-${h.mint}`} className={`card card-hover scroll-mt-28 overflow-hidden ${open ? "ring-1 ring-[color-mix(in_srgb,var(--accent)_35%,transparent)]" : ""}`}>
      <div className="p-4 sm:p-5">
        <div className="flex flex-wrap items-start gap-3">
          <TokenAvatar symbol={h.symbol} mint={h.mint} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-semibold">{h.symbol}</h3>
              <Badge tone={verdict.tone}>{verdict.label}</Badge>
              {h.holderAlarm ? (
                <Badge tone="bad">
                  <Users size={11} /> Holders leaving
                </Badge>
              ) : null}
            </div>
            <div className="truncate text-xs text-muted">{h.name}</div>
          </div>
          <div className="flex w-full gap-2 sm:w-auto">
            <button className="btn flex-1 sm:flex-none" onClick={onToggle} aria-expanded={open}>
              Details <ChevronDown size={15} className={`transition-transform ${open ? "rotate-180" : ""}`} />
            </button>
            <Link className="btn btn-primary flex-1 sm:flex-none" href={`/plan/${scanId}/${h.mint}`}>
              Plan exit <ArrowRight size={15} />
            </Link>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 rounded-xl bg-panel-2 p-3.5 sm:grid-cols-4">
          <Metric label="Marked value" sub={<>Price <Val v={v.price} /></>}>
            <Val v={v.marked} />
          </Metric>
          <Metric
            label="Sells for, all at once"
            sub={
              haircut !== null ? (
                <span className={haircut > 500 ? "text-bad" : haircut > 100 ? "text-warn" : "text-good"}>
                  {haircut > 0 ? "−" : "+"}
                  {formatValue(Math.abs(haircut) / 100, "pct")} vs marked
                </span>
              ) : (
                "no full-size route"
              )
            }
          >
            <Val v={v.realisable} fallback="No route" />
          </Metric>
          <Metric label="Clean exit takes" sub={<>at your limits</>}>
            <Val v={v.daysToExit} fallback="No clean exit" />
          </Metric>
          <Metric label="Top holders, 7 days" sub={h.holderAlarm ? <span className="text-bad">cutting their share</span> : v.holderDelta ? "share change" : "no data"}>
            {v.holderDelta ? <Val v={v.holderDelta} /> : <span className="text-muted">n/a</span>}
          </Metric>
        </div>

        {h.flags.length || h.launch ? (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {h.launch ? <LaunchChip l={h.launch} /> : null}
            {h.flags.map((f) => (
              <Badge key={f.code} tone={f.code === "holder_race" || f.code === "honeypot" ? "bad" : "warn"} title={f.text}>
                <TriangleAlert size={11} /> {FLAG_NAMES[f.code] ?? f.code.replace(/_/g, " ")}
              </Badge>
            ))}
          </div>
        ) : null}
      </div>

      {open ? (
        <div className="rise border-t border-line bg-[color-mix(in_srgb,var(--panel-2)_50%,var(--panel))] p-4 sm:p-5">
          {h.curve ? (
            <section className="mb-6">
              <h4 className="eyebrow mb-1">Chart price against what the pool pays</h4>
              <p className="mb-3 text-xs leading-relaxed text-muted">
                Each dot is a Jupiter quote for one sale of that size. The shaded gap is what selling that much at once gives up against the Coingecko chart price of <Val v={v.price} />. Hover a dot for its numbers.
              </p>
              <PoolPayChart
                points={h.curve.points}
                chartPriceUsd={v.price.value}
                positionTokens={v.balance.value}
                capSharePct={v.impactCapUsd.value !== null && v.marked.value > 0 ? (100 * v.impactCapUsd.value) / v.marked.value : null}
              />
            </section>
          ) : null}
          <div className="grid gap-6 lg:grid-cols-3">
            <section>
              <h4 className="eyebrow mb-3">Price impact by sale size</h4>
              <ImpactCurve h={h} />
              <p className="mt-3 text-xs leading-relaxed text-muted">
                Largest single sale within your impact limit: <Val v={v.impactCapUsd} />. Pool liquidity <Val v={v.reserve} />.
              </p>
            </section>
            <section>
              <h4 className="eyebrow mb-3">Trading volume by hour</h4>
              {h.profile ? <HourBars hourly={h.profile.hourlyUsd} busiest={h.profile.busiestHours} /> : <p className="text-sm text-muted">No hourly candles for this pool.</p>}
              <p className="mt-3 text-xs leading-relaxed text-muted">
                24h volume <Val v={v.volume24h} />, last hour <Val v={v.volume1h} />. You can sell about <Val v={v.dailyCapacityUsd} /> a day within both limits.
              </p>
            </section>
            <section className="space-y-3">
              <h4 className="eyebrow">Holders and profit</h4>
              <p className="text-xs leading-relaxed text-muted">
                The top holders own <Val v={v.holderShareNow} /> of supply; <Val v={v.holderSellers} /> of them sold on net this week.
              </p>
              <div className="grid grid-cols-2 gap-2">
                <div className="card-quiet p-2.5">
                  <div className="text-[0.68rem] text-faint">Realised PnL</div>
                  <div className="text-sm font-semibold num">
                    <Val v={v.realizedPnl} />
                  </div>
                </div>
                <div className="card-quiet p-2.5">
                  <div className="text-[0.68rem] text-faint">Unrealised PnL</div>
                  <div className="text-sm font-semibold num">
                    <Val v={v.unrealizedPnl} />
                  </div>
                </div>
              </div>
              {h.errors.length ? <p className="text-xs text-warn">Some data was missing: {h.errors.join(". ")}</p> : null}
              <div className="flex flex-wrap gap-2 pt-1">
                <button className="btn btn-sm" onClick={onAnalyst} disabled={notes?.busy}>
                  {notes?.busy ? <Spinner size={13} /> : <Wand2 size={13} />} {notes?.busy ? "Analysing" : "Analyst notes"}
                </button>
                <Link className="btn btn-sm" href={`/backtest?mint=${h.mint}&positionUsd=${Math.round(v.marked.value)}`}>
                  <FlaskConical size={13} /> Backtest
                </Link>
              </div>
            </section>
          </div>
          {notes && !notes.busy ? (
            <div className="rise mt-5 rounded-xl border border-line bg-panel p-4">
              {notes.error ? <p className="text-sm text-bad">{notes.error}</p> : null}
              <ul className="space-y-2 text-sm">
                {notes.notes.map((note, i) => (
                  <li key={i} className="flex gap-2.5">
                    <Badge tone={note.severity === "risk" ? "bad" : note.severity === "warn" ? "warn" : "neutral"} className="mt-0.5">
                      {note.severity}
                    </Badge>
                    <span className="leading-relaxed">
                      <Grounded text={note.text} values={notes.evidence} />
                    </span>
                  </li>
                ))}
              </ul>
              {notes.by ? (
                <p className="mt-3 text-xs text-faint">
                  {notes.by === "claude" ? "Analyst agent" : "Rule-based notes"}
                  {notes.toolsUsed.length ? `, pulled ${notes.toolsUsed.join(", ")}` : ""}. Every figure links to its source.
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

/** Ranks holdings from easiest exit (1) to hardest. Holdings without the inputs get no rank. */
function ranks(holdings: HoldingReport[]) {
  const oneShot = new Map<string, number>();
  const steward = new Map<string, number>();
  const withImpact = holdings.filter((h) => typeof h.values.impactAtFull.value === "number");
  [...withImpact].sort((a, b) => (a.values.impactAtFull.value as number) - (b.values.impactAtFull.value as number)).forEach((h, i) => oneShot.set(h.mint, i + 1));
  const score = (h: HoldingReport) =>
    exitScore({
      impactBps: h.values.impactAtFull.value as number,
      daysToExit: (h.values.daysToExit.value as number | null) ?? Infinity,
      holderDeltaPp: h.values.holderDelta?.value ?? null,
    });
  [...withImpact].sort((a, b) => score(a) - score(b)).forEach((h, i) => steward.set(h.mint, i + 1));
  return { oneShot, steward };
}

function ExitLadder({ report, onPick }: { report: ExitReport; onPick: (mint: string) => void }) {
  const { oneShot, steward } = ranks(report.holdings);
  const moved = report.holdings.filter((h) => oneShot.has(h.mint) && oneShot.get(h.mint) !== steward.get(h.mint)).length;
  return (
    <Panel
      title="Exit ladder"
      icon={<Layers size={13} />}
      right={
        <span className="font-mono text-[0.65rem] uppercase tracking-wider text-faint">
          {moved > 0 ? <span className="text-warn">{moved} re-ranked</span> : "ranks agree"} · quote vs Steward
        </span>
      }
    >
      <div className="overflow-x-auto">
        <table className="table min-w-[860px] num">
          <thead>
            <tr>
              <th>Token</th>
              <th className="!text-right">Marked</th>
              <th className="!text-right">Sells at once</th>
              <th className="!text-right">Impact, all now</th>
              <th className="!text-right">Clean exit</th>
              <th className="!text-right">Top holders 7d</th>
              <th className="!text-center" title="Rank by Jupiter impact alone, 1 is easiest">Quote rank</th>
              <th className="!text-center" title="Rank by impact plus days to exit plus holder race, 1 is easiest">Steward rank</th>
              <th>Read</th>
            </tr>
          </thead>
          <tbody>
            {report.holdings.map((h) => {
              const v = h.values;
              const verdict = exitVerdict(v.daysToExit.value as number | null, v.haircut.value as number | null);
              const q = oneShot.get(h.mint);
              const st = steward.get(h.mint);
              const shift = q && st ? st - q : 0;
              return (
                <tr key={h.mint} className="cursor-pointer" onClick={() => onPick(h.mint)}>
                  <td>
                    <span className="flex items-center gap-2.5">
                      <TokenAvatar symbol={h.symbol} mint={h.mint} size={24} />
                      <span className="font-semibold">{h.symbol}</span>
                      {h.holderAlarm ? <Users size={12} className="text-bad" aria-label="Holders leaving" /> : null}
                    </span>
                  </td>
                  <td className="text-right"><Val v={v.marked} /></td>
                  <td className="text-right"><Val v={v.realisable} /></td>
                  <td className="text-right"><Val v={v.impactAtFull} /></td>
                  <td className="text-right"><Val v={v.daysToExit} fallback="no route" /></td>
                  <td className="text-right"><Val v={v.holderDelta} /></td>
                  <td className="text-center">{q ?? "n/a"}</td>
                  <td className="text-center">
                    {st ?? "n/a"}
                    {shift !== 0 ? <span className={`ml-1 text-[0.65rem] ${shift > 0 ? "text-bad" : "text-good"}`}>{shift > 0 ? "▼" : "▲"}{Math.abs(shift)}</span> : null}
                  </td>
                  <td>
                    <Badge tone={verdict.tone}>{verdict.label}</Badge>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="border-t border-line px-4 py-2.5 text-[0.7rem] text-faint">
        Quote rank orders tokens by Jupiter price impact alone. Steward rank adds days to a clean exit and whether top holders are selling. A ▼ means the token is harder to exit
        than its quote suggests. Click a row to open it.
      </p>
    </Panel>
  );
}

export function ReportView({ report, watchLink = null }: { report: ExitReport; watchLink?: string | null }) {
  const [open, setOpen] = useState<string | null>(report.holdings[0]?.mint ?? null);
  const [summary, setSummary] = useState<{ text: string; by: string } | null>(null);
  const [summaryBusy, setSummaryBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [notes, setNotes] = useState<Record<string, Notes>>({});
  const allValues: Sourced<unknown>[] = [report.totals.marked, report.totals.realisable, ...report.holdings.flatMap((h) => h.evidence)];

  async function writeSummary() {
    setSummaryBusy(true);
    try {
      const r = await fetch(`/api/report/${report.scanId}/narrate`, { method: "POST" }).then((r) => r.json());
      if (r.error) throw new Error(r.error);
      setSummary(r);
    } catch (e) {
      setSummary({ text: `Could not write the summary: ${(e as Error).message}`, by: "error" });
    } finally {
      setSummaryBusy(false);
    }
  }

  async function runAnalyst(mint: string) {
    setNotes((n) => ({ ...n, [mint]: { notes: [], evidence: [], by: "", toolsUsed: [], busy: true } }));
    try {
      const r = await fetch(`/api/report/${report.scanId}/analyze`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mint }),
      }).then((r) => r.json());
      if (r.error) throw new Error(r.error);
      setNotes((n) => ({ ...n, [mint]: r }));
    } catch (e) {
      setNotes((n) => ({ ...n, [mint]: { notes: [], evidence: [], by: "", toolsUsed: [], error: (e as Error).message } }));
    }
  }

  async function copyWallet() {
    try {
      await navigator.clipboard.writeText(report.wallet);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore
    }
  }

  const t = report.totals;
  // Selling can beat the mark when the chart price lags the pool; that is no loss.
  const lostPct = t.marked.value > 0 ? Math.max(0, (1 - t.realisable.value / t.marked.value) * 100) : 0;
  const isHard = (h: HoldingReport) => exitVerdict(h.values.daysToExit.value as number | null, h.values.haircut.value as number | null).tone === "bad";
  const hard = report.holdings.filter(isHard).length;
  const alarms = report.holdings.filter((h) => h.holderAlarm).length;
  const isRisky = (h: HoldingReport) => h.flags.some((f) => f.code === "mint_authority" || f.code === "freeze_authority" || f.code === "honeypot");
  const risky = report.holdings.filter(isRisky).length;
  const attention = report.holdings.filter((h) => h.holderAlarm || isHard(h) || isRisky(h)).length;
  const keptPct = t.marked.value > 0 ? Math.max(0, Math.min(100, (100 * t.realisable.value) / t.marked.value)) : 0;

  return (
    <div className="space-y-6">
      <div className="space-y-4">
        <Stepper step={2} />
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Exit report</h1>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
              <button onClick={copyWallet} className="inline-flex items-center gap-1.5 rounded-md bg-panel-2 px-2 py-1 font-mono hover:text-text" title="Copy wallet address">
                {shortAddr(report.wallet)} <Copy size={11} /> {copied ? <span className="font-sans text-good">copied</span> : null}
              </button>
              <span>Built {new Date(report.builtAt).toLocaleString()}</span>
              <span>
                Limits {formatValue(report.params.maxImpactBps / 100, "pct")} impact · {formatValue(report.params.maxParticipationPct, "pct")} of volume
              </span>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {watchLink ? (
              <a className="btn" href={watchLink} target="_blank" rel="noreferrer" title="Hourly holder checks on these tokens, plus alerts from any run on this wallet, in Telegram">
                <BellRing size={14} /> Watch on Telegram
              </a>
            ) : null}
            <Link href={`/execution/${report.wallet}`} className="btn" title="This wallet's swaps over the last 30 days, scored against the market in the same pool and minute">
              <Gauge size={14} /> What past swaps cost
            </Link>
            <Link href={`/cleanup/${report.wallet}`} className="btn" title="Close the empty token accounts in this wallet and take back the SOL they hold for rent">
              <Recycle size={14} /> Reclaim rent
            </Link>
            <Link href="/" className="btn">
              <RefreshCw size={14} /> Check another wallet
            </Link>
          </div>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Marked value" hint="What the chart price says">
          <Val v={t.marked} />
        </Kpi>
        <Kpi label="Sells for today" hint="Selling each token in one go on Jupiter">
          <Val v={t.realisable} />
        </Kpi>
        <Kpi label="Lost to price impact" tone={lostPct > 5 ? "bad" : lostPct > 1 ? "warn" : "good"} hint={<span className="block pt-1"><span className="block h-1.5 overflow-hidden rounded-full bg-panel-3"><span className="block h-full rounded-full bg-good" style={{ width: `${keptPct}%` }} /></span></span>}>
          {formatValue(lostPct, "pct")}
        </Kpi>
        <Kpi label="Need attention" tone={attention > 0 ? "warn" : "good"} hint={attention > 0 ? [hard ? `${hard} hard to exit` : "", alarms ? `${alarms} with holders leaving` : "", risky ? `${risky} with contract risks` : ""].filter(Boolean).join(" · ") : "Every token can be exited cleanly"}>
          {attention > 0 ? `${attention} of ${report.holdings.length}` : "None"}
        </Kpi>
      </div>
      <div className="-mt-3 text-right">
        <CgCredit />
      </div>

      <div className="card p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <Sparkles size={16} className="text-accent" /> Summary
          </h2>
          <button className="btn btn-sm" onClick={writeSummary} disabled={summaryBusy}>
            {summaryBusy ? <Spinner size={13} /> : <Wand2 size={13} />} {summaryBusy ? "Writing" : summary ? "Rewrite" : "Write summary"}
          </button>
        </div>
        {summary ? (
          <p className="rise mt-3 text-[0.95rem] leading-relaxed">
            <Grounded text={summary.text} values={allValues} />
            <Badge className="ml-2 align-middle">{summary.by === "claude" ? "Narrator agent, checked" : summary.by === "template" ? "Template" : summary.by}</Badge>
          </p>
        ) : (
          <p className="mt-2 text-sm text-muted">A plain-English read of this wallet. The writer can only use figures from the report, so every number links back to its source.</p>
        )}
      </div>

      {report.holdings.length > 1 ? (
        <ExitLadder
          report={report}
          onPick={(mint) => {
            setOpen(mint);
            requestAnimationFrame(() => document.getElementById(`h-${mint}`)?.scrollIntoView({ behavior: "smooth", block: "start" }));
          }}
        />
      ) : null}

      <WalletExitPanel report={report} />

      <section className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold tracking-tight">Your tokens</h2>
            <p className="text-sm text-muted">Largest positions first. Pick one and press Plan exit.</p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs text-faint">
            <Info size={13} /> Dotted figures show their source on hover · <CgCredit />
          </span>
        </div>
        {report.holdings.length === 0 ? (
          <div className="card">
            <EmptyState icon={<BarChart3 size={20} />} title="No tokens could be checked">
              The wallet has no long-tail tokens with a DEX pool on Coingecko, or every lookup failed. See the list below.
            </EmptyState>
          </div>
        ) : (
          report.holdings.map((h) => (
            <HoldingCard
              key={h.mint}
              h={h}
              scanId={report.scanId}
              open={open === h.mint}
              onToggle={() => setOpen(open === h.mint ? null : h.mint)}
              notes={notes[h.mint]}
              onAnalyst={() => runAnalyst(h.mint)}
            />
          ))
        )}
      </section>

      {report.skipped.length ? (
        <details className="card group p-4 text-sm">
          <summary className="flex cursor-pointer list-none items-center justify-between text-muted hover:text-text">
            <span>{report.skipped.length} tokens were not checked</span>
            <ChevronDown size={16} className="transition-transform group-open:rotate-180" />
          </summary>
          <ul className="mt-3 divide-y divide-line text-xs">
            {report.skipped.map((s) => (
              <li key={s.mint} className="flex justify-between gap-3 py-2">
                <span className="font-mono">{s.symbol || shortAddr(s.mint)}</span>
                <span className="text-right text-muted">{s.reason}</span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      {report.holdings.some((h) => h.holderAlarm) ? (
        <Banner tone="warn" title="Top holders are selling some of these tokens">
          When the biggest holders cut their share, the price can fall while you wait. Steward pauses a run on those tokens until you confirm.
        </Banner>
      ) : null}
    </div>
  );
}

const STAGE: Record<string, string> = { new: "on bonding curve", aboutToGraduate: "about to graduate", graduated: "graduated" };

/** Where a StonkFun token is in its life: stage, quote pair and launch tax, from StonkFun's launch record. */
function LaunchChip({ l }: { l: NonNullable<HoldingReport["launch"]> }) {
  const parts = [STAGE[l.status] ?? l.status];
  if (l.quoteSymbol) parts.push(`paired with ${l.quoteSymbol}`);
  if (l.transferFeeBps) parts.push(`${l.transferFeeBps / 100}% tax`);
  const title = `Launched on StonkFun${l.createdAt ? ` ${l.createdAt.slice(0, 10)}` : ""}${l.graduatedAt ? `, graduated to a pool ${l.graduatedAt.slice(0, 10)}` : ""}. Source: StonkFun public API.`;
  return (
    <Badge tone={l.onBondingCurve ? "warn" : "neutral"} title={title}>
      StonkFun · {parts.join(" · ")}
    </Badge>
  );
}
