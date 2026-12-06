"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, ArrowRight, Boxes, FastForward, Play } from "lucide-react";
import { formatValue, isArmed, saleWindow } from "@steward/core";
import type { WalletExitState } from "@steward/engine";
import { loadRunToken } from "@/lib/run-token";
import { LedDot, Panel } from "./desk";
import { Badge, Banner, Kpi, ProgressBar, Spinner, TokenAvatar, plural, shortAddr, utc } from "./ui";

type Run = WalletExitState["runs"][number];

function statusOf(r: Run): { label: string; tone: "good" | "warn" | "bad" | "off" } {
  if (r.finished) return { label: "finished", tone: "off" };
  if (r.killSwitch) return { label: "stopped", tone: "bad" };
  if (isArmed(r)) return { label: "armed", tone: "warn" };
  if (r.pendingSignature) return { label: "needs signature", tone: "warn" };
  if (r.paused) return { label: "paused", tone: "warn" };
  return { label: "running", tone: "good" };
}

/** Combined view of a whole-wallet exit: every token's run in exit order, and one button to run them all. */
export function WalletExitView({ initial }: { initial: WalletExitState }) {
  const [g, setG] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [notes, setNotes] = useState<Array<{ symbol: string; note: string }>>([]);
  const [error, setError] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  useEffect(() => setToken(loadRunToken(initial.runs[0].runId)), [initial.runs]);

  const refresh = useCallback(async () => {
    const r = await fetch(`/api/wallet-exit/${g.groupId}`).then((r) => r.json());
    if (!r.error) setG(r);
  }, [g.groupId]);

  useEffect(() => {
    const t = setInterval(refresh, 15_000);
    return () => clearInterval(t);
  }, [refresh]);

  async function tickAll(force: boolean) {
    setBusy(force ? "force" : "due");
    setError(null);
    try {
      const r = await fetch(`/api/wallet-exit/${g.groupId}/tick`, {
        method: "POST",
        headers: { "content-type": "application/json", ...(token ? { "x-run-token": token } : {}) },
        body: JSON.stringify({ force }),
      }).then((r) => r.json());
      if (r.error) throw new Error(r.error);
      setNotes(r.notes);
      if (r.state) setG(r.state);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const value = (r: Run) => (r.context ? r.context.priceUsd : 0);
  const targetUsd = g.runs.reduce((a, r) => a + (r.plan?.targetTokens ?? 0) * value(r), 0);
  const soldUsdAtMark = g.runs.reduce((a, r) => a + r.soldTokens * value(r), 0);
  const proceeds = g.runs.reduce((a, r) => a + r.proceedsUsd, 0);
  const done = g.runs.filter((r) => r.finished).length;
  const pct = targetUsd > 0 ? (100 * soldUsdAtMark) / targetUsd : 0;
  // An armed run's schedule is only what would run if it fired now, so it has no next sale yet.
  const next = g.runs
    .filter((r) => !isArmed(r))
    .flatMap((r) => r.tranches.filter((t) => t.status === "pending" || t.status === "blocked").map((t) => ({ at: t.at, symbol: r.context?.symbol ?? "?" })))
    .sort((a, b) => a.at.localeCompare(b.at))[0];
  const open = g.runs.length - done;
  // A take-profit ladder is one token in several armed runs; a whole-wallet exit is one run per token.
  const ladder = g.runs.length > 0 && g.runs.every((r) => r.mandate?.trigger && r.mandate.tokenMint === g.runs[0].mandate?.tokenMint);
  const armed = g.runs.filter((r) => isArmed(r)).length;
  const symbol = g.runs[0]?.context?.symbol ?? "?";

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-3 font-mono text-[0.68rem] uppercase tracking-[0.14em] text-faint">
          <span className="flex items-center gap-2 text-accent-text">
            <LedDot tone={open ? "good" : "off"} pulse={!!open} /> {ladder ? "Take-profit ladder" : "Whole-wallet exit"}
          </span>
          <span>{shortAddr(g.wallet)}</span>
          <span>Paper</span>
        </div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
          {ladder ? `Selling ${symbol} in ${plural(g.runs.length, "step")} on the way up` : `Exiting ${plural(g.runs.length, "token")}`}
        </h1>
        {ladder ? (
          <p className="text-sm text-muted">
            {armed ? `${plural(armed, "rung")} still armed.` : "Every rung has fired or ended."} Each rung starts when both the Coingecko pool price and a Jupiter quote clear its level, then sells its share under the usual checks.
          </p>
        ) : null}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Sold so far" hint={<ProgressBar value={pct} className="mt-1.5" />}>
          {formatValue(pct, "pct")}
        </Kpi>
        <Kpi label="Proceeds" hint={`from ${plural(g.runs.reduce((a, r) => a + r.fills.length, 0), "sale")}`}>
          {formatValue(proceeds, "usd")}
        </Kpi>
        <Kpi label={ladder ? "Rungs finished" : "Runs finished"} hint={open ? (ladder && armed ? `${armed} armed` : `${open} still selling`) : "all done"}>
          {done}/{g.runs.length}
        </Kpi>
        <Kpi label="Next sale" hint={next ? next.symbol : armed ? "rungs wait for their levels" : "nothing scheduled"}>
          <span className="text-lg" suppressHydrationWarning>{next ? saleWindow(next.at, new Date().toISOString()) : armed ? "on trigger" : "none"}</span>
        </Kpi>
      </div>

      <section className="card flex flex-wrap items-center gap-2 p-3 sm:p-4">
        <button className="btn btn-primary" disabled={!!busy || !open || !token} onClick={() => tickAll(true)}>
          {busy === "force" ? <Spinner size={15} /> : <FastForward size={15} />} {ladder ? "Check every rung now" : "Next sale on every token"}
        </button>
        <button className="btn" disabled={!!busy || !open || !token} onClick={() => tickAll(false)}>
          {busy === "due" ? <Spinner size={15} /> : <Play size={15} />} Run due sales
        </button>
        <span className="text-xs text-muted">{token ? (ladder ? "An armed rung only checks its level; a fired rung sells its next sale." : "Each sale still passes all eight checks for its own token.") : "View only: this exit was started in another browser."}</span>
      </section>

      {error ? <Banner tone="bad">{error}</Banner> : null}
      {notes.length ? (
        <Banner tone="info" title="Last round">
          {notes.map((n) => `${n.symbol}: ${n.note}`).join(" · ")}
        </Banner>
      ) : null}

      <Panel title={ladder ? "Rungs" : "Exit order"} icon={<Boxes size={13} />}>
        <ul className="divide-y divide-line">
          {g.runs.map((r) => {
            const st = statusOf(r);
            const p = r.plan && r.plan.targetTokens > 0 ? (100 * r.soldTokens) / r.plan.targetTokens : 0;
            const nx = r.tranches.filter((t) => t.status === "pending" || t.status === "blocked").sort((a, b) => a.at.localeCompare(b.at))[0];
            return (
              <li key={r.runId}>
                <Link href={`/run/${r.runId}`} className="group grid gap-3 px-4 py-3 hover:bg-panel-2 sm:grid-cols-[2.5rem_1.3fr_1fr_1.2fr_auto] sm:items-center">
                  <span className="font-mono text-xs text-faint">#{r.priority?.rank ?? "?"}</span>
                  <span className="flex min-w-0 items-center gap-2.5">
                    <TokenAvatar symbol={r.context?.symbol ?? "?"} mint={r.mandate?.tokenMint ?? r.runId} size={28} />
                    <span className="min-w-0">
                      <span className="block font-semibold">{r.context?.symbol}</span>
                      {r.priority?.urgent ? (
                        <Badge tone="bad">
                          <AlertTriangle size={11} /> {r.priority.reason}
                        </Badge>
                      ) : (
                        <span className="block truncate text-xs text-muted">{r.priority?.reason}</span>
                      )}
                    </span>
                  </span>
                  <span>
                    <ProgressBar value={p} />
                    <span className="num mt-1 block text-xs text-muted">
                      {formatValue(p, "pct")} · {formatValue(r.proceedsUsd, "usd")}
                    </span>
                  </span>
                  <span className="text-xs text-muted">
                    {isArmed(r)
                      ? `waiting for its level · then ${r.mandate?.deadlineHours} h to sell`
                      : `${r.mandate?.deadlineHours} h deadline · ${nx ? `next ${utc(nx.at).slice(5)}` : "no sale left"}`}
                  </span>
                  <span className="flex items-center gap-2 font-mono text-[0.68rem] uppercase tracking-wider text-muted">
                    <LedDot tone={st.tone} pulse={st.tone === "good"} /> {st.label}
                    <ArrowRight size={13} className="transition-transform group-hover:translate-x-0.5" />
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </Panel>
    </div>
  );
}
