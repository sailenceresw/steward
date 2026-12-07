"use client";

import Link from "next/link";
import { useWallet } from "@solana/wallet-adapter-react";
import { VersionedTransaction } from "@solana/web3.js";
import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, BrainCircuit, SquareTerminal, CircleStop, FastForward, FileText, ListOrdered, MonitorPlay, OctagonX, Play, PenLine, ShieldCheck, ShieldOff, Sparkles, Users, Wand2 } from "lucide-react";
import { describeTrigger, formatValue, isArmed, saleWindow, watchEndsAt, type Candle, type ReplayStep, type RunState, type Source, type Sourced } from "@steward/core";
import { RunPriceChart } from "./charts";
import { loadRunToken } from "@/lib/run-token";
import { ACTIONS, blockName, GUARD_NAMES } from "./labels";
import { AllowancePanel, type AllowancePanelInfo } from "./allowance-panel";
import { BlinkShare } from "./blink-share";
import { TradeReplay } from "./replay/trade-replay";
import { RunLog } from "./run-log";
import { Timeline } from "./timeline";
import { Badge, Banner, EmptyState, ProgressBar, Spinner, Stepper, TokenAvatar, utc, type Tone } from "./ui";
import { Grounded, Val } from "./val";
import { WalletButton } from "./wallet-button";

const b64ToBytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const bytesToB64 = (bytes: Uint8Array) => {
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
};

const STATUS: Record<string, { tone: Tone; label: string }> = {
  pending: { tone: "neutral", label: "Scheduled" },
  blocked: { tone: "warn", label: "Held back" },
  awaiting_signature: { tone: "warn", label: "Needs signature" },
  filled: { tone: "good", label: "Sold" },
  skipped: { tone: "bad", label: "Skipped" },
};

type TabKey = "log" | "replay" | "sales" | "checks" | "supervisor" | "report";

function byLabel(values: Sourced<unknown>[] | undefined, label: string) {
  return values?.find((v) => v.label === label) ?? null;
}

type RunPrices = { candles: Candle[]; source: Source; startMs: number; endMs: number } | null;

export function RunView({ initial, liveEnabled, alertsLink = null, prices = null, replay = [], allowance = null }: { initial: RunState; liveEnabled: boolean; alertsLink?: string | null; prices?: RunPrices; replay?: ReplayStep[]; allowance?: AllowancePanelInfo | null }) {
  const [s, setS] = useState<RunState>(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [auto, setAuto] = useState(false);
  const [tab, setTab] = useState<TabKey>("log");
  const [steps, setSteps] = useState<ReplayStep[]>(replay);
  const [highlight, setHighlight] = useState<string | null>(null);
  // ?tab=replay opens the Replay tab directly, for links such as "Watch a real exit". Old ?tab=kitchen links still work.
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("tab");
    if (t === "replay" || t === "kitchen") setTab("replay");
    else if (t === "log") setTab("log");
  }, []);
  // The replay reads the event log, so fetch it again when the tab opens after new events.
  useEffect(() => {
    if (tab !== "replay") return;
    fetch(`/api/runs/${initial.runId}/replay`)
      .then((r) => r.json())
      .then((j) => (Array.isArray(j.steps) ? setSteps(j.steps) : null))
      .catch(() => null);
  }, [tab, initial.runId, s.version]);
  const [summary, setSummary] = useState<{ text: string; by: string; values: Sourced<unknown>[] } | null>(null);
  const wallet = useWallet();
  const id = s.runId;
  // Read after mount: localStorage does not exist during the server render.
  const [token, setToken] = useState<string | null>(null);
  useEffect(() => setToken(loadRunToken(id)), [id]);
  const canControl = !s.ownerTokenHash || !!token;

  const refresh = useCallback(async () => {
    // The owner's token unlocks the exact sale times; without it the API gives planned hours.
    const t = loadRunToken(id);
    const r = await fetch(`/api/runs/${id}`, t ? { headers: { "x-run-token": t } } : undefined).then((r) => r.json());
    if (!r.error) setS(r);
  }, [id]);

  async function post(path: string, body: unknown, label: string) {
    setBusy(label);
    setError(null);
    try {
      const headers: Record<string, string> = { "content-type": "application/json" };
      if (token) headers["x-run-token"] = token;
      const r = await fetch(`/api/runs/${id}${path}`, { method: "POST", headers, body: JSON.stringify(body) });
      const j = await r.json();
      if (!r.ok || j.error) throw new Error(j.error ?? `HTTP ${r.status}`);
      if (j.state) setS(j.state);
      else if (j.runId) setS(j);
      if (j.note) setNote(j.note);
      return j;
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  useEffect(() => {
    const t = setInterval(refresh, 15_000);
    return () => clearInterval(t);
  }, [refresh]);

  // Optional: tick from this page every minute; only due tranches execute.
  useEffect(() => {
    if (!auto || s.finished) return;
    const t = setInterval(() => {
      if (!busy) void post("/tick", { force: false }, "auto");
    }, 60_000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, s.finished, busy]);

  async function signLive() {
    const p = s.pendingSignature;
    if (!p) return;
    setError(null);
    if (!wallet.publicKey || !wallet.signTransaction) return setError("Connect Phantom first.");
    if (wallet.publicKey.toBase58() !== s.wallet) return setError(`Connect the wallet this run sells from (${s.wallet.slice(0, 4)}…${s.wallet.slice(-4)}).`);
    // Rebuild the tranche now: the guards rerun on fresh data and the transaction will not have expired.
    const prepared = await post("/prepare", {}, "prepare");
    const fresh = prepared?.state?.pendingSignature as RunState["pendingSignature"] | undefined;
    if (!fresh) return;
    setBusy("sign");
    try {
      const tx = VersionedTransaction.deserialize(b64ToBytes(fresh.transaction));
      const signed = await wallet.signTransaction(tx);
      setBusy(null);
      await post("/live", { signedTransaction: bytesToB64(signed.serialize()) }, "send");
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  }

  async function writeSummary() {
    const r = await post("/narrate", {}, "narrate");
    if (r) setSummary(r);
  }

  const m = s.mandate;
  const ctx = s.context;
  if (!m || !ctx || !s.plan) return <p className="text-muted">This run has no plan.</p>;
  const pct = s.plan.targetTokens > 0 ? (100 * s.soldTokens) / s.plan.targetTokens : 0;
  const status: { tone: Tone; label: string; live: boolean } = s.finished
    ? { tone: "neutral", label: "Finished", live: false }
    : s.killSwitch
      ? { tone: "bad", label: "Stopped by kill switch", live: false }
      : isArmed(s)
        ? { tone: "warn", label: "Armed, watching", live: true }
      : s.pendingSignature
        ? { tone: "warn", label: "Waiting for your signature", live: true }
        : s.paused
          ? { tone: "warn", label: "Paused", live: false }
          : { tone: "good", label: "Running", live: true };
  const alarmPause = s.paused && s.guardLog.some((g) => !g.result.pass && g.result.guard === "holderAlarm");
  const blocks = [...s.guardLog].reverse();
  const blockCount = s.guardLog.filter((g) => !g.result.pass).length;
  const evidence = [...(ctx.evidence ?? []), ...s.fills.flatMap((f) => f.values ?? []), ...s.proposals.flatMap((p: any) => p.values ?? [])];
  const benchmarked = s.fills.filter((f) => f.benchmark);
  const avgBench = benchmarked.length ? benchmarked.reduce((x, f) => x + f.benchmark!.bps, 0) / benchmarked.length : null;
  const next = s.tranches.filter((t) => t.status === "pending" || t.status === "blocked").sort((a, b) => a.at.localeCompare(b.at))[0];
  const avgPrice = s.soldTokens > 0 ? s.proceedsUsd / s.soldTokens : null;

  const TABS: Array<{ key: TabKey; label: string; Icon: typeof ListOrdered; count?: number }> = [
    { key: "log", label: "Desk log", Icon: SquareTerminal },
    { key: "replay", label: "Replay", Icon: MonitorPlay },
    { key: "sales", label: "Sales", Icon: ListOrdered, count: s.tranches.length },
    { key: "checks", label: "Safety checks", Icon: ShieldCheck, count: s.guardLog.length },
    { key: "supervisor", label: "Supervisor", Icon: BrainCircuit, count: s.proposals.length },
    { key: "report", label: "Fill report", Icon: FileText },
  ];

  return (
    <div className="space-y-6">
      <div className="space-y-4">
        <Stepper step={3} />
        <Link href={s.groupId ? `/exit/${s.groupId}` : "/runs"} className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-text">
          <ArrowLeft size={14} /> {s.groupId ? "Whole-wallet exit" : "All runs"}
        </Link>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-4">
            <TokenAvatar symbol={ctx.symbol} mint={m.tokenMint} size={48} />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{ctx.symbol} exit</h1>
                <Badge tone={m.mode === "live" ? "warn" : "accent"}>{m.mode === "live" ? "Live" : "Paper"}</Badge>
              </div>
              <p className="mt-1 text-sm text-muted">“{s.ruleText}”</p>
            </div>
          </div>
          <span className="inline-flex items-center gap-2.5 rounded-md border border-line bg-panel px-3 py-1.5 font-mono text-xs font-semibold uppercase tracking-wider">
            <span className={`led ${status.tone === "good" ? "led-good" : status.tone === "warn" ? "led-warn" : status.tone === "bad" ? "led-bad" : ""} ${status.live ? "pulse" : ""}`} />
            {status.label}
          </span>
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          <Badge>Sell {formatValue(m.sellFraction * 100, "pct")}</Badge>
          {isArmed(s) ? <Badge tone="warn">Watching until {utc(watchEndsAt(s)!)}</Badge> : <Badge>Deadline {utc(s.plan.deadline)}</Badge>}
          {m.trigger ? <Badge tone="accent">Starts {describeTrigger(m.trigger)}</Badge> : null}
          <Badge>Max impact {formatValue(m.maxImpactBps / 100, "pct")}</Badge>
          <Badge>Max {formatValue(m.maxParticipationPct, "pct")} of volume</Badge>
          {m.minPriceUsd ? <Badge>Floor {formatValue(m.minPriceUsd, "price")}</Badge> : null}
        </div>
      </div>

      <section className="card p-5 sm:p-6">
        <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr_1fr_1fr]">
          <div>
            <div className="text-xs font-medium text-muted">Sold so far</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-3xl font-semibold tracking-tight num">{formatValue(pct, "pct")}</span>
              <span className="text-sm text-muted num">
                {formatValue(s.soldTokens, "tokens")} of {formatValue(s.plan.targetTokens, "tokens")} {ctx.symbol}
              </span>
            </div>
            <ProgressBar value={pct} className="mt-3" />
            <div className="mt-2 text-xs text-muted" suppressHydrationWarning>
              {s.finished ? `Finished: ${s.finished.reason}` : isArmed(s) ? "No sale until the trigger fires" : next ? `Next sale ${saleWindow(next.at, new Date().toISOString())}` : "No sales left"}
            </div>
            {ctx.schedule && !s.finished ? <div className="mt-1 text-[0.7rem] text-faint">{ctx.schedule.note}</div> : null}
          </div>
          <div>
            <div className="text-xs font-medium text-muted">Proceeds</div>
            <div className="mt-1 text-2xl font-semibold tracking-tight num">{formatValue(s.proceedsUsd, "usd")}</div>
            <div className="text-xs text-muted">{s.fills.length} sales{avgPrice ? ` · avg ${formatValue(avgPrice, "price")}` : ""}</div>
          </div>
          <div>
            <div className="text-xs font-medium text-muted">Vs market price</div>
            <div className={`mt-1 text-2xl font-semibold tracking-tight num ${avgBench === null ? "text-faint" : avgBench >= 0 ? "text-good" : "text-warn"}`}>
              {avgBench === null ? "n/a" : `${avgBench >= 0 ? "+" : ""}${formatValue(avgBench / 100, "pct")}`}
            </div>
            <div className="text-xs text-muted">average, against pool trades that minute</div>
          </div>
          <div>
            <div className="text-xs font-medium text-muted">Held back by checks</div>
            <div className="mt-1 text-2xl font-semibold tracking-tight num">{blockCount}</div>
            <div className="text-xs text-muted">{s.tranches.filter((t) => t.status === "skipped").length} skipped, size carried forward</div>
          </div>
        </div>
      </section>

      {isArmed(s) ? (
        <Banner tone="warn" title={`Armed: nothing sells until it starts ${describeTrigger(m.trigger!)}`}>
          Steward checks every hour until {utc(watchEndsAt(s)!)}. A price level needs both the Coingecko pool price and a Jupiter quote past it.{m.trigger?.trailingPct ? ` The trailing stop measures from the highest hourly Coingecko close since the run was armed${s.lastWatch?.peakUsd ? `, ${formatValue(s.lastWatch.peakUsd, "price")} so far` : ""}.` : ""} When it fires, the exit is planned
          from that hour at that price, with {m.deadlineHours} hours to sell, and every sale still passes the safety checks.
          {s.lastWatch ? (
            <span className="mt-1.5 block font-mono text-xs text-text">
              Last check {utc(s.lastWatch.at)}: {s.lastWatch.note}.
            </span>
          ) : (
            <span className="mt-1.5 block text-xs">No check has run yet. The schedule below is the plan if it fired now.</span>
          )}
        </Banner>
      ) : s.triggered ? (
        <Banner tone="good" title={`Trigger fired ${utc(s.triggered.at)}`}>
          {s.triggered.reason}. The exit was planned at that moment.
        </Banner>
      ) : null}

      {!canControl ? (
        <Banner tone="info" title="View only">
          This run was started in another browser. You can follow it here, but only that browser can run sales, sign, or stop it.
        </Banner>
      ) : !s.finished ? (
        <section className="card flex flex-wrap items-center gap-2 p-3 sm:p-4">
          <button className="btn btn-primary" disabled={!!busy || !!s.pendingSignature} onClick={() => post("/tick", { force: true }, "force")} title="Runs the next sale now instead of waiting for its hour">
            {busy === "force" ? <Spinner size={15} /> : <FastForward size={15} />} {busy === "force" ? (isArmed(s) ? "Checking" : "Selling") : isArmed(s) ? "Check trigger now" : "Run next sale now"}
          </button>
          <button className="btn" disabled={!!busy} onClick={() => post("/tick", { force: false }, "tick")} title="Runs only sales whose hour has come">
            {busy === "tick" ? <Spinner size={15} /> : <Play size={15} />} Run due sales
          </button>
          <label className="ml-1 inline-flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-muted hover:text-text">
            <span className={`relative inline-block h-5 w-9 rounded-full transition-colors ${auto ? "bg-accent" : "bg-panel-3"}`}>
              <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${auto ? "left-[18px]" : "left-0.5"}`} />
            </span>
            <input type="checkbox" className="sr-only" checked={auto} onChange={(e) => setAuto(e.target.checked)} />
            Auto-run while this page is open
          </label>
          <div className="ml-auto flex flex-wrap gap-2">
            {s.killSwitch ? (
              <button className="btn" disabled={!!busy} onClick={() => post("/control", { action: "resume" }, "resume")}>
                <ShieldCheck size={15} /> Release kill switch
              </button>
            ) : (
              <button className="btn btn-danger" disabled={!!busy} onClick={() => post("/control", { action: "kill" }, "kill")}>
                <OctagonX size={15} /> Kill switch
              </button>
            )}
            <button className="btn btn-ghost" disabled={!!busy} onClick={() => confirm("End this run? Nothing more will be sold.") && post("/control", { action: "finish" }, "finish")}>
              <CircleStop size={15} /> End run
            </button>
          </div>
        </section>
      ) : null}

      {allowance ? <AllowancePanel s={s} info={allowance} canControl={canControl} busy={busy} post={post} onError={setError} /> : null}

      {canControl && alarmPause && !s.alarmAcknowledged ? (
        <Banner
          tone="warn"
          title="Paused: top holders are cutting their share"
          action={
            <button className="btn btn-sm" disabled={!!busy} onClick={() => post("/control", { action: "ack_alarm" }, "ack")}>
              <Users size={13} /> I understand, continue
            </button>
          }
        >
          Big holders selling can push the price down while you wait. Continue only if you still want to sell on this schedule.
        </Banner>
      ) : null}

      {canControl && m.mode === "live" && s.pendingSignature ? (
        <section className="card overflow-hidden border-[color-mix(in_srgb,var(--warn)_45%,var(--line))]">
          <div className="flex flex-wrap items-center gap-4 bg-warn-soft p-4 sm:p-5">
            <span className="grid h-10 w-10 place-items-center rounded-full bg-warn text-white">
              <PenLine size={18} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="font-semibold">
                Sale {s.pendingSignature.trancheIndex + 1} passed every check. Sign to sell {formatValue(s.pendingSignature.sizeTokens, "tokens")} {ctx.symbol}.
              </div>
              <p className="text-sm text-muted">Steward rechecks the market and gets a fresh Jupiter transaction, then Phantom asks you to sign. Your key never leaves Phantom.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <WalletButton />
              <button className="btn btn-primary" disabled={!!busy || !liveEnabled} onClick={signLive}>
                {busy === "prepare" || busy === "sign" || busy === "send" ? <Spinner size={15} /> : <PenLine size={15} />}
                {busy === "prepare" ? "Checking the market" : busy === "sign" ? "Waiting for Phantom" : busy === "send" ? "Landing the swap" : "Sign and sell"}
              </button>
              <button className="btn btn-ghost" disabled={!!busy} onClick={() => post("/control", { action: "cancel_signature" }, "cancel")}>
                Skip for now
              </button>
            </div>
          </div>
        </section>
      ) : null}

      {note ? <Banner tone="info">{note}</Banner> : null}
      {error ? <Banner tone="bad">{error}</Banner> : null}

      {!s.finished ? <BlinkShare runId={id} live={m.mode === "live"} alertsLink={alertsLink} /> : null}

      {prices ? (
        <section className="card p-4 sm:p-5">
          <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-semibold">Price and your sales</h2>
            <span className="text-[0.7rem] text-faint">Hourly pool candles from Coingecko, fetched {formatValue(prices.source.fetchedAt, "time")}</span>
          </div>
          <RunPriceChart
            candles={prices.candles}
            fills={s.fills}
            startMs={prices.startMs}
            endMs={s.finished ? Date.parse(s.finished.at) : Math.max(prices.endMs, ...s.fills.map((f) => Date.parse(f.at)))}
            startPriceUsd={ctx.priceUsd}
            floorUsd={m.minPriceUsd ?? null}
          />
        </section>
      ) : null}

      <section className="card p-4 sm:p-5">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Schedule</h2>
          <div className="flex flex-wrap gap-3 text-[0.7rem] text-muted">
            {[
              ["var(--accent)", "Scheduled"],
              ["var(--good)", "Sold"],
              ["var(--warn)", "Held back"],
              ["var(--bad)", "Skipped"],
            ].map(([c, l]) => (
              <span key={l} className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-sm" style={{ background: c }} /> {l}
              </span>
            ))}
          </div>
        </div>
        <Timeline tranches={s.tranches} start={s.createdAt ?? s.tranches[0]?.at} deadline={s.plan.deadline} profile={ctx.profileHourlyUsd} />
      </section>

      <section className="card overflow-hidden">
        <div className="flex gap-5 overflow-x-auto border-b border-line px-5" role="tablist">
          {TABS.map(({ key, label, Icon, count }) => (
            <button key={key} role="tab" aria-selected={tab === key} data-active={tab === key} className="tab inline-flex items-center gap-1.5" onClick={() => setTab(key)}>
              <Icon size={15} /> {label}
              {count !== undefined ? <span className="rounded-full bg-panel-2 px-1.5 text-[0.68rem] text-muted num">{count}</span> : null}
            </button>
          ))}
        </div>

        {tab === "log" ? <RunLog s={s} highlightAt={highlight} /> : null}
        {tab === "replay" ? (
          <div className="p-4 sm:p-5">
            <TradeReplay
              steps={steps}
              onOpenLog={(step) => {
                setHighlight(step.at);
                setTab("log");
              }}
            />
          </div>
        ) : null}

        {tab === "sales" ? (
          <div className="overflow-x-auto">
            <table className="table min-w-[760px] num">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Scheduled</th>
                  <th className="!text-right">Planned</th>
                  <th>Status</th>
                  <th className="!text-right">Sold</th>
                  <th className="!text-right">Received</th>
                  <th className="!text-right">Vs market</th>
                  <th className="!text-right">Impact est. / actual</th>
                </tr>
              </thead>
              <tbody>
                {s.tranches.map((t) => {
                  const f = t.fill;
                  const st = STATUS[t.status] ?? STATUS.pending;
                  return (
                    <tr key={t.index}>
                      <td className="text-faint">{t.index + 1}</td>
                      <td>
                        {utc(t.at)}
                        {t.early ? <Badge className="ml-2">run early</Badge> : null}
                      </td>
                      <td className="text-right">{formatValue(t.plannedTokens, "tokens")}</td>
                      <td>
                        <Badge tone={st.tone}>{st.label}</Badge>
                        {t.retries ? <span className="ml-1.5 text-xs text-faint">{t.retries}×</span> : null}
                      </td>
                      <td className="text-right">{f ? <Val v={byLabel(f.values, "Tokens sold")} /> : <span className="text-faint">·</span>}</td>
                      <td className="text-right">{f ? <Val v={byLabel(f.values, "USD received")} /> : <span className="text-faint">·</span>}</td>
                      <td className={`text-right ${f?.benchmark ? (f.benchmark.bps >= 0 ? "text-good" : "text-warn") : ""}`}>
                        {f ? (
                          f.benchmark ? (
                            <>
                              <Val v={f.values?.find((x) => x.label?.startsWith("Fill vs market")) ?? null} />
                              <span className="ml-1 text-[0.65rem] text-faint">{f.benchmark.windowSeconds <= 120 ? "1m" : `${Math.round(f.benchmark.windowSeconds / 60)}m`}</span>
                            </>
                          ) : (
                            <span className="text-xs text-faint">no trades nearby</span>
                          )
                        ) : (
                          <span className="text-faint">·</span>
                        )}
                      </td>
                      <td className="text-right">
                        {f ? (
                          <>
                            <Val v={byLabel(f.values, "Planned impact")} /> / <Val v={byLabel(f.values, "Realised impact")} />
                          </>
                        ) : (
                          formatValue(t.expectedImpactBps / 100, "pct")
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}

        {tab === "checks" ? (
          <div className="p-5">
            <p className="text-sm text-muted">Before every sale, eight checks run in order. The first one that fails holds the sale back.</p>
            <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs">
              {Object.values(GUARD_NAMES).map((g, i, a) => (
                <span key={g} className="inline-flex items-center gap-1.5">
                  <Badge>{g}</Badge>
                  {i < a.length - 1 ? <span className="text-faint">→</span> : null}
                </span>
              ))}
            </div>
            {blocks.length === 0 ? (
              <EmptyState icon={<ShieldOff size={18} />} title="No sale has been checked yet">
                Press Run next sale now, or wait for the first scheduled hour.
              </EmptyState>
            ) : (
              <ul className="mt-4 space-y-2">
                {blocks.map((g, i) => (
                  <li key={i} className="card-quiet p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={g.result.pass ? "good" : "bad"}>{g.result.pass ? "All checks passed" : `Held back: ${blockName((g.result as any).guard)}`}</Badge>
                      <span className="text-xs text-muted">
                        Sale {g.trancheIndex + 1} · {g.at.slice(11, 19)} UTC{g.skipped ? " · skipped, size moved to the next sale" : ""}
                      </span>
                    </div>
                    {!g.result.pass ? <p className="mt-1.5 text-sm">{(g.result as any).reason}</p> : null}
                    <div className="mt-2 flex flex-wrap gap-1">
                      {g.trail.map((x) => (
                        <span key={x.guard} title={x.detail} className={`chip ${x.unavailable ? "bg-warn-soft text-warn" : x.pass ? "bg-panel text-muted" : "bg-bad-soft text-bad"}`}>
                          {x.unavailable ? "?" : x.pass ? "✓" : "✕"} {blockName(x.guard)}
                        </span>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : null}

        {tab === "supervisor" ? (
          <div className="p-5">
            <p className="text-sm text-muted">Each tick the supervisor suggests continuing, slowing down, speeding up, pausing or stopping. It can only make the plan more careful, never looser.</p>
            {s.proposals.length === 0 ? (
              <EmptyState icon={<BrainCircuit size={18} />} title="No suggestions yet">
                The supervisor speaks up the first time a sale is due.
              </EmptyState>
            ) : (
              <ul className="mt-4 space-y-2">
                {[...s.proposals].reverse().map((p: any, i) => (
                  <li key={i} className="card-quiet p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="accent">{ACTIONS[p.proposal.action] ?? p.proposal.action}</Badge>
                      <span className="text-xs text-muted">
                        {p.by === "claude" ? "Supervisor agent" : "Rules"} · sale {p.trancheIndex + 1} · {p.at.slice(11, 19)} UTC
                      </span>
                    </div>
                    <p className="mt-1.5 text-sm leading-relaxed">
                      <Grounded text={p.proposal.reason} values={evidence} />
                    </p>
                    <p className="mt-1 text-xs text-muted">
                      Sale size {formatValue(p.applied.sizeTokens, "tokens")}, impact limit {formatValue(p.applied.effectiveMaxImpactBps / 100, "pct")}
                      {p.applied.notes.length ? ` · ${p.applied.notes.join("; ")}` : ""}
                      {p.rejected ? ` · model output rejected: ${p.rejected}` : ""}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : null}

        {tab === "report" ? (
          <div className="p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-muted">A plain-English account of this exit. Every figure links to the event it came from.</p>
              <button className="btn btn-sm" onClick={writeSummary} disabled={!!busy}>
                {busy === "narrate" ? <Spinner size={13} /> : <Wand2 size={13} />} {summary ? "Rewrite" : "Write fill report"}
              </button>
            </div>
            {summary ? (
              <div className="rise mt-4 rounded-xl border border-line bg-panel-2 p-4">
                <p className="text-[0.95rem] leading-relaxed">
                  <Grounded text={summary.text} values={summary.values} />
                </p>
                <p className="mt-2 flex items-center gap-1.5 text-xs text-faint">
                  <Sparkles size={12} /> {summary.by === "claude" ? "Narrator agent, grounding checked" : "Template"}
                </p>
              </div>
            ) : (
              <p className="mt-3 text-xs text-faint">
                Paper sales use the live Jupiter quote at the moment the sale runs. Each sale is scored against the volume-weighted price of pool trades in the same minute.
              </p>
            )}
          </div>
        ) : null}
      </section>
    </div>
  );
}
