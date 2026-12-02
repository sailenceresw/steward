"use client";

import Link from "next/link";
import { Fragment, useState } from "react";
import { formatValue, type ExitReport, type HoldingReport, type Sourced } from "@steward/core";
import { Grounded, Val } from "./val";

type Note = { text: string; severity: "info" | "warn" | "risk"; citedValueIds: string[] };

function HourBars({ hourly, busiest }: { hourly: number[]; busiest: number[] }) {
  const max = Math.max(...hourly, 1);
  const top = new Set(busiest.slice(0, 6));
  return (
    <div>
      <div className="flex h-16 items-end gap-[2px]">
        {hourly.map((v, h) => (
          <div
            key={h}
            title={`${String(h).padStart(2, "0")}:00 UTC · ${formatValue(v, "usd")}`}
            className={`flex-1 rounded-t-sm ${top.has(h) ? "bg-accent" : "bg-line"}`}
            style={{ height: `${Math.max(2, (v / max) * 100)}%` }}
          />
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[0.65rem] text-muted">
        <span>00 UTC</span>
        <span>06</span>
        <span>12</span>
        <span>18</span>
        <span>23</span>
      </div>
    </div>
  );
}

function Curve({ h }: { h: HoldingReport }) {
  if (!h.curve) return <p className="text-sm text-muted">No quotes.</p>;
  return (
    <table className="w-full text-xs">
      <thead className="text-muted">
        <tr>
          <th className="text-left font-normal">Sell size</th>
          <th className="text-right font-normal">Jupiter out</th>
          <th className="text-right font-normal">Impact</th>
        </tr>
      </thead>
      <tbody className="num">
        {h.curve.points.map((p, i) => (
          <tr key={i}>
            <td>{formatValue(p.tokens, "tokens")}</td>
            <td className="text-right">{formatValue(p.outUsd, "usd")}</td>
            <td className="text-right">{formatValue(p.impactBps, "bps")}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function haircutTone(v: number | null) {
  if (v === null) return "text-muted";
  if (v > 500) return "text-bad";
  if (v > 100) return "text-warn";
  return "text-good";
}

export function ReportView({ report }: { report: ExitReport }) {
  const [open, setOpen] = useState<string | null>(report.holdings[0]?.mint ?? null);
  const [summary, setSummary] = useState<{ text: string; by: string } | null>(null);
  const [summaryBusy, setSummaryBusy] = useState(false);
  const [notes, setNotes] = useState<Record<string, { notes: Note[]; evidence: Sourced<unknown>[]; by: string; toolsUsed: string[]; busy?: boolean; error?: string }>>({});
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

  const t = report.totals;
  const gapPct = t.marked.value > 0 ? (1 - t.realisable.value / t.marked.value) * 100 : 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold">Exit report</h1>
          <p className="font-mono text-xs text-muted">
            {report.wallet} · {new Date(report.builtAt).toLocaleString()} · balances from {report.balanceSource === "coingecko" ? "Coingecko" : "Solana RPC"}
          </p>
        </div>
        <div className="text-sm text-muted">
          Limits: {formatValue(report.params.maxImpactBps, "bps")} impact, {formatValue(report.params.maxParticipationPct, "pct")} of hourly volume
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="card p-4">
          <div className="text-xs text-muted">Marked value</div>
          <div className="mt-1 text-2xl font-semibold">
            <Val v={t.marked} />
          </div>
        </div>
        <div className="card p-4">
          <div className="text-xs text-muted">Realisable if sold at once</div>
          <div className="mt-1 text-2xl font-semibold">
            <Val v={t.realisable} />
          </div>
        </div>
        <div className="card p-4">
          <div className="text-xs text-muted">Lost to impact selling everything now</div>
          <div className={`mt-1 text-2xl font-semibold num ${haircutTone(gapPct * 100)}`}>{formatValue(gapPct, "pct")}</div>
        </div>
      </div>

      <div className="card p-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold">Summary</h2>
          <button className="btn" onClick={writeSummary} disabled={summaryBusy}>
            {summaryBusy ? "Writing…" : summary ? "Rewrite" : "Write summary"}
          </button>
        </div>
        {summary ? (
          <p className="mt-2 text-sm leading-relaxed">
            <Grounded text={summary.text} values={allValues} />
            <span className="ml-2 chip bg-panel-2 text-muted">{summary.by === "claude" ? "Narrator agent, grounding checked" : summary.by === "template" ? "Template" : summary.by}</span>
          </p>
        ) : (
          <p className="mt-2 text-sm text-muted">The narrator writes text with value placeholders only; every figure is filled in from the report.</p>
        )}
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full min-w-[860px] text-sm">
          <thead className="border-b border-line text-left text-xs text-muted">
            <tr>
              <th className="p-3 font-medium">Token</th>
              <th className="p-3 text-right font-medium">Marked</th>
              <th className="p-3 text-right font-medium">Realisable</th>
              <th className="p-3 text-right font-medium">Haircut</th>
              <th className="p-3 text-right font-medium">Days to exit</th>
              <th className="p-3 font-medium">Holder race (7d)</th>
              <th className="p-3 text-right font-medium">PnL real. / unreal.</th>
              <th className="p-3 font-medium">Flags</th>
            </tr>
          </thead>
          <tbody>
            {report.holdings.map((h) => {
              const v = h.values;
              const isOpen = open === h.mint;
              const n = notes[h.mint];
              return (
                <Fragment key={h.mint}>
                  <tr className={`cursor-pointer border-b border-line hover:bg-panel-2 ${isOpen ? "bg-panel-2" : ""}`} onClick={() => setOpen(isOpen ? null : h.mint)}>
                    <td className="p-3">
                      <div className="font-semibold">{h.symbol}</div>
                      <div className="text-xs text-muted">{h.name}</div>
                    </td>
                    <td className="p-3 text-right"><Val v={v.marked} /></td>
                    <td className="p-3 text-right"><Val v={v.realisable} /></td>
                    <td className={`p-3 text-right ${haircutTone(v.haircut.value as number | null)}`}><Val v={v.haircut} /></td>
                    <td className="p-3 text-right"><Val v={v.daysToExit} fallback="no clean exit" /></td>
                    <td className="p-3">
                      {v.holderDelta ? (
                        <span className={h.holderAlarm ? "text-bad" : "text-muted"}>
                          <Val v={v.holderDelta} /> {h.holderAlarm ? <span className="chip ml-1 bg-bad-soft text-bad">leaving</span> : null}
                        </span>
                      ) : (
                        <span className="text-muted">n/a</span>
                      )}
                    </td>
                    <td className="p-3 text-right text-xs">
                      <Val v={v.realizedPnl} /> / <Val v={v.unrealizedPnl} />
                    </td>
                    <td className="p-3">
                      <div className="flex flex-wrap gap-1">
                        {h.flags.map((f) => (
                          <span key={f.code} title={f.text} className={`chip ${f.code === "holder_race" || f.code === "honeypot" ? "bg-bad-soft text-bad" : "bg-warn-soft text-warn"}`}>
                            {f.code.replace("_", " ")}
                          </span>
                        ))}
                      </div>
                    </td>
                  </tr>
                  {isOpen ? (
                    <tr className="border-b border-line">
                      <td colSpan={8} className="bg-panel-2 p-4">
                        <div className="grid gap-5 lg:grid-cols-3">
                          <div>
                            <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Jupiter impact curve</h4>
                            <Curve h={h} />
                            <p className="mt-2 text-xs text-muted">
                              Largest sale under the impact limit: <Val v={v.impactCapUsd} />. Liquidity: <Val v={v.reserve} />.
                            </p>
                          </div>
                          <div>
                            <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Volume by hour (7 day average)</h4>
                            {h.profile ? <HourBars hourly={h.profile.hourlyUsd} busiest={h.profile.busiestHours} /> : <p className="text-sm text-muted">No candles.</p>}
                            <p className="mt-2 text-xs text-muted">
                              24h volume <Val v={v.volume24h} />, last hour <Val v={v.volume1h} />. Sellable per day under both caps <Val v={v.dailyCapacityUsd} />.
                            </p>
                          </div>
                          <div className="space-y-2">
                            <h4 className="text-xs font-semibold uppercase tracking-wide text-muted">Holders and risk</h4>
                            <p className="text-xs text-muted">
                              Top holders now hold <Val v={v.holderShareNow} />, <Val v={v.holderSellers} /> of them net selling this week.
                            </p>
                            {h.errors.length ? <p className="text-xs text-warn">{h.errors.join(". ")}</p> : null}
                            <div className="flex flex-wrap gap-2 pt-1">
                              <Link className="btn btn-primary" href={`/plan/${report.scanId}/${h.mint}`}>
                                Plan exit
                              </Link>
                              <button className="btn" onClick={() => runAnalyst(h.mint)} disabled={n?.busy}>
                                {n?.busy ? "Analysing…" : "Analyst notes"}
                              </button>
                              <Link className="btn" href={`/backtest?mint=${h.mint}&positionUsd=${Math.round(v.marked.value)}`}>
                                Backtest
                              </Link>
                            </div>
                          </div>
                        </div>
                        {n && !n.busy ? (
                          <div className="mt-4 rounded-lg border border-line bg-panel p-3">
                            {n.error ? <p className="text-sm text-bad">{n.error}</p> : null}
                            <ul className="space-y-1.5 text-sm">
                              {n.notes.map((note, i) => (
                                <li key={i} className="flex gap-2">
                                  <span className={`chip mt-0.5 ${note.severity === "risk" ? "bg-bad-soft text-bad" : note.severity === "warn" ? "bg-warn-soft text-warn" : "bg-panel-2 text-muted"}`}>{note.severity}</span>
                                  <span>
                                    <Grounded text={note.text} values={n.evidence} />
                                  </span>
                                </li>
                              ))}
                            </ul>
                            {n.by ? (
                              <p className="mt-2 text-xs text-muted">
                                {n.by === "claude" ? "Analyst agent" : "Rule-based notes"}
                                {n.toolsUsed.length ? `, pulled: ${n.toolsUsed.join(", ")}` : ""}. Every note cites values in this holding's evidence set.
                              </p>
                            ) : null}
                          </div>
                        ) : null}
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              );
            })}
          </tbody>
        </table>
        {report.holdings.length === 0 ? <p className="p-4 text-sm text-muted">No holdings could be checked.</p> : null}
      </div>

      {report.skipped.length ? (
        <details className="card p-4 text-sm">
          <summary className="cursor-pointer text-muted">{report.skipped.length} tokens not checked</summary>
          <ul className="mt-2 space-y-1 text-xs text-muted">
            {report.skipped.map((s) => (
              <li key={s.mint}>
                <span className="font-mono">{s.symbol || s.mint.slice(0, 6)}</span>: {s.reason}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
