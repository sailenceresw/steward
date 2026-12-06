"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, BellRing, CalendarClock, ChevronDown, FileText, MessageSquareText, Rocket, ShieldCheck, Wand2 } from "lucide-react";
import { describeTrigger, formatValue, type ExitPlan, type HoldingReport, type Mandate, type PlanVolumeCheck } from "@steward/core";
import { saveRunToken } from "@/lib/run-token";
import { LadderCard } from "./ladder-card";
import { Timeline } from "./timeline";
import { Badge, Banner, Spinner, Stepper, TokenAvatar, utc } from "./ui";
import { Grounded, Val } from "./val";

const EXAMPLES = [
  "get out of {S} within 3 days, never lose more than 2% to impact",
  "sell half my {S} over the next 48 hours, max 1% slippage, no more than 5% of volume",
  "exit {S} by end of week but not below $X",
  "sell all my {S} within 6 hours if it drops below $T",
  "sell half my {S} if it rises above $U, trailing stop 20%",
];

const WATCH = [
  { h: 24, label: "1 day" },
  { h: 72, label: "3 days" },
  { h: 168, label: "1 week" },
  { h: 336, label: "2 weeks" },
  { h: 720, label: "30 days" },
];

const DEADLINES = [
  { h: 6, label: "6 hours" },
  { h: 24, label: "1 day" },
  { h: 72, label: "3 days" },
  { h: 168, label: "1 week" },
];

type IntentResponse =
  | { kind: "mandate"; mandate: Mandate; defaultsUsed: string[]; by: string; error?: string }
  | { kind: "question"; question: string; by: string; error?: string };

function describe(m: Mandate, symbol: string) {
  const parts = [`Sell ${Math.round(m.sellFraction * 100)}% of ${symbol} within ${m.deadlineHours} hours`, `max ${m.maxImpactBps / 100}% price impact`, `at most ${m.maxParticipationPct}% of hourly volume`];
  if (m.minPriceUsd) parts.push(`not below ${m.minPriceUsd}`);
  const head = parts.join(", ");
  return m.trigger ? `Wait ${m.trigger.watchHours < 48 ? `${m.trigger.watchHours} hours` : `${Math.round(m.trigger.watchHours / 24)} days`} and start ${describeTrigger(m.trigger)}. Then: ${head.charAt(0).toLowerCase()}${head.slice(1)}` : head;
}

function Slider({ label, value, display, min, max, step, onChange, help }: { label: string; value: number; display: string; min: number; max: number; step: number; onChange: (v: number) => void; help: string }) {
  return (
    <label className="block">
      <span className="label flex items-baseline justify-between">
        {label} <b className="text-sm text-text num">{display}</b>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
      <span className="text-[0.7rem] text-faint">{help}</span>
    </label>
  );
}

export function PlanView({ scanId, holding, liveEnabled }: { scanId: string; holding: HoldingReport; liveEnabled: boolean }) {
  const router = useRouter();
  const v = holding.values;
  const price = v.price.value;
  const [rule, setRule] = useState(EXAMPLES[0].replace("{S}", holding.symbol));
  const [busy, setBusy] = useState<string | null>(null);
  const [intent, setIntent] = useState<IntentResponse | null>(null);
  const [edited, setEdited] = useState(true);
  const [mandate, setMandate] = useState<Mandate>({ tokenMint: holding.mint, sellFraction: 1, deadlineHours: 72, maxImpactBps: 200, maxParticipationPct: 10, mode: "paper" });
  const [plan, setPlan] = useState<ExitPlan | null>(null);
  const [volumeCheck, setVolumeCheck] = useState<PlanVolumeCheck | null>(null);
  const [obfuscation, setObfuscation] = useState(false);
  const [planning, setPlanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showTable, setShowTable] = useState(false);
  const req = useRef(0);

  async function call(url: string, body: unknown) {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json();
    if (!r.ok || j.error) throw new Error(j.error ?? `HTTP ${r.status}`);
    return j;
  }

  // Re-plan shortly after any change, so the summary always matches the controls.
  useEffect(() => {
    const id = ++req.current;
    setPlanning(true);
    const t = setTimeout(async () => {
      try {
        const r = await call("/api/plan/preview", { scanId, mandate });
        if (id !== req.current) return;
        setPlan(r.plan);
        setVolumeCheck(r.context?.volumeCheck ?? null);
        setObfuscation(!!r.obfuscation);
        setError(null);
      } catch (e) {
        if (id !== req.current) return;
        setPlan(null);
        setVolumeCheck(null);
        setError((e as Error).message);
      } finally {
        if (id === req.current) setPlanning(false);
      }
    }, 400);
    return () => clearTimeout(t);
  }, [mandate, scanId]);

  async function parse() {
    setBusy("parse");
    setError(null);
    try {
      const r: IntentResponse = await call("/api/intent", { text: rule, scanId, mint: holding.mint });
      setIntent(r);
      if (r.kind === "mandate") {
        setMandate({ ...r.mandate, mode: mandate.mode });
        setEdited(false);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function confirm() {
    setBusy("confirm");
    setError(null);
    try {
      const ruleText = edited ? describe(mandate, holding.symbol) : rule;
      const r = await call("/api/runs", { scanId, mandate, ruleText, parsedBy: edited ? "user" : (intent?.by ?? "user") });
      saveRunToken(r.runId, r.ownerToken);
      router.push(`/run/${r.runId}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  }

  const set = (patch: Partial<Mandate>) => {
    setMandate((m) => ({ ...m, ...patch }));
    setEdited(true);
  };

  const estProceeds = plan ? plan.tranches.reduce((a, t) => a + t.sizeTokens * price * (1 - t.expectedImpactBps / 10_000), 0) : 0;
  const avgImpact = plan && plan.plannedTokens > 0 ? plan.tranches.reduce((a, t) => a + t.expectedImpactBps * t.sizeTokens, 0) / plan.plannedTokens : 0;
  const coverage = plan && plan.targetTokens > 0 ? (100 * plan.plannedTokens) / plan.targetTokens : 0;

  return (
    <div className="space-y-6">
      <div className="space-y-4">
        <Stepper step={2} />
        <Link href={`/report/${scanId}`} className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-text">
          <ArrowLeft size={14} /> Back to the report
        </Link>
        <div className="flex flex-wrap items-center gap-4">
          <TokenAvatar symbol={holding.symbol} mint={holding.mint} size={48} />
          <div>
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Plan the {holding.symbol} exit</h1>
            <p className="mt-1 text-sm text-muted">
              You hold <Val v={v.balance} /> {holding.symbol}, marked at <Val v={v.marked} />. Selling it all at once gets about <Val v={v.realisable} fallback="no route" />.
            </p>
          </div>
        </div>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[1fr_380px]">
        <div className="space-y-5">
          <section className="card p-5">
            <h2 className="flex items-center gap-2 font-semibold">
              <MessageSquareText size={17} className="text-accent" /> Say it in your own words
              <span className="text-xs font-normal text-faint">optional</span>
            </h2>
            <p className="mt-1 text-sm text-muted">Steward reads your rule and fills in the settings below. You confirm everything before it starts.</p>
            <textarea id="rule" aria-label="Your exit rule" className="input mt-3 min-h-[76px] resize-y" value={rule} onChange={(e) => setRule(e.target.value)} />
            <div className="mt-2.5 flex flex-wrap gap-2">
              {EXAMPLES.map((ex) => {
                const text = ex.replace("{S}", holding.symbol).replace("$X", formatValue(price * 0.8, "price")).replace("$T", formatValue(price * 0.85, "price")).replace("$U", formatValue(price * 2, "price"));
                return (
                  <button key={ex} type="button" className="chip-btn" data-active={rule === text} onClick={() => setRule(text)}>
                    {text}
                  </button>
                );
              })}
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button className="btn btn-primary" onClick={parse} disabled={!!busy || !rule.trim()}>
                {busy === "parse" ? <Spinner size={15} /> : <Wand2 size={15} />} {busy === "parse" ? "Reading your rule" : "Apply this rule"}
              </button>
              {intent && intent.kind === "mandate" && !edited ? (
                <span className="text-xs text-good">
                  Applied{intent.by === "claude" ? " by the intent agent" : ""}. {intent.defaultsUsed.length ? `Defaults used for ${intent.defaultsUsed.join(", ")}.` : ""}
                </span>
              ) : null}
            </div>
            {intent?.error ? <p className="mt-2 text-xs text-warn">{intent.error}</p> : null}
            {intent?.kind === "question" ? (
              <div className="mt-3">
                <Banner tone="warn" title="One question first">
                  {intent.question}
                </Banner>
              </div>
            ) : null}
          </section>

          <section className="card p-5">
            <h2 className="flex items-center gap-2 font-semibold">
              <ShieldCheck size={17} className="text-accent" /> Exit settings
            </h2>
            <p className="mt-1 text-sm text-muted">The plan updates as you change these.</p>

            <div className="mt-5 grid gap-6 sm:grid-cols-2">
              <div>
                <Slider
                  label="How much to sell"
                  value={Math.round(mandate.sellFraction * 100)}
                  display={`${Math.round(mandate.sellFraction * 100)}%`}
                  min={1}
                  max={100}
                  step={1}
                  onChange={(x) => set({ sellFraction: x / 100 })}
                  help={`About ${formatValue(v.balance.value * mandate.sellFraction, "tokens")} ${holding.symbol}`}
                />
                <div className="mt-2 flex gap-1.5">
                  {[25, 50, 100].map((p) => (
                    <button key={p} type="button" className="chip-btn" data-active={Math.round(mandate.sellFraction * 100) === p} onClick={() => set({ sellFraction: p / 100 })}>
                      {p === 100 ? "All" : `${p}%`}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <span className="label flex items-baseline justify-between">
                  Finish within <b className="text-sm text-text num">{mandate.deadlineHours < 48 ? `${mandate.deadlineHours} h` : `${+(mandate.deadlineHours / 24).toFixed(1)} days`}</b>
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {DEADLINES.map((d) => (
                    <button key={d.h} type="button" className="chip-btn" data-active={mandate.deadlineHours === d.h} onClick={() => set({ deadlineHours: d.h })}>
                      {d.label}
                    </button>
                  ))}
                </div>
                <div className="mt-2 flex items-center gap-2">
                  <input
                    className="input w-24 py-1.5 text-sm"
                    type="number"
                    min={1}
                    max={720}
                    value={mandate.deadlineHours}
                    onChange={(e) => set({ deadlineHours: Math.max(1, Math.min(720, Number(e.target.value) || 1)) })}
                    aria-label="Deadline in hours"
                  />
                  <span className="text-xs text-faint">hours, up to 30 days</span>
                </div>
              </div>
              <Slider
                label="Max price impact per sale"
                value={mandate.maxImpactBps / 100}
                display={`${(mandate.maxImpactBps / 100).toFixed(2).replace(/\.?0+$/, "")}%`}
                min={0.25}
                max={10}
                step={0.25}
                onChange={(x) => set({ maxImpactBps: Math.round(x * 100) })}
                help="Lower is gentler on the price, but each sale is smaller."
              />
              <Slider
                label="Max share of each hour's volume"
                value={mandate.maxParticipationPct}
                display={`${mandate.maxParticipationPct}%`}
                min={1}
                max={50}
                step={1}
                onChange={(x) => set({ maxParticipationPct: x })}
                help="Keeps your sales a small part of normal trading."
              />
              <label className="block">
                <span className="label">Price floor (optional)</span>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-faint">$</span>
                  <input
                    className="input pl-6"
                    type="number"
                    step="any"
                    min={0}
                    value={mandate.minPriceUsd ?? ""}
                    placeholder={`none · now ${formatValue(price, "price")}`}
                    onChange={(e) => set({ minPriceUsd: e.target.value && Number(e.target.value) > 0 ? Number(e.target.value) : undefined })}
                  />
                </div>
                <span className="text-[0.7rem] text-faint">Steward stops selling while the price is below this.</span>
              </label>
              <fieldset className="sm:col-span-2 rounded-xl border border-line bg-panel-2 p-3.5">
                <label className="flex items-center gap-2 text-sm font-medium">
                  <input
                    type="checkbox"
                    checked={!!mandate.trigger}
                    onChange={(e) => set({ trigger: e.target.checked ? { priceBelowUsd: Number((price * 0.8).toPrecision(4)), watchHours: 336 } : undefined })}
                  />
                  <BellRing size={14} className="text-accent" /> Wait for a trigger (stop-loss, take-profit, trailing stop)
                </label>
                <p className="mt-1 text-[0.7rem] text-faint">
                  Sell nothing now. Each hour Steward checks the trigger; when it fires, the exit is planned from that moment and the deadline counts from then. Any one condition starts it, so a take-profit and a stop-loss together cancel each other.
                </p>
                {mandate.trigger ? (
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <div className="space-y-3">
                      <label className="block">
                        <span className="label">Stop-loss: start when the price falls under</span>
                        <div className="relative">
                          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-faint">$</span>
                          <input
                            className="input pl-6"
                            type="number"
                            step="any"
                            min={0}
                            value={mandate.trigger.priceBelowUsd ?? ""}
                            placeholder={`off · now ${formatValue(price, "price")}`}
                            onChange={(e) => set({ trigger: { ...mandate.trigger!, priceBelowUsd: e.target.value && Number(e.target.value) > 0 ? Number(e.target.value) : undefined } })}
                          />
                        </div>
                      </label>
                      <label className="block">
                        <span className="label">Take profit: start when the price rises above</span>
                        <div className="relative">
                          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-faint">$</span>
                          <input
                            className="input pl-6"
                            type="number"
                            step="any"
                            min={0}
                            value={mandate.trigger.priceAboveUsd ?? ""}
                            placeholder={`off · 2x is ${formatValue(price * 2, "price")}`}
                            onChange={(e) => set({ trigger: { ...mandate.trigger!, priceAboveUsd: e.target.value && Number(e.target.value) > 0 ? Number(e.target.value) : undefined } })}
                          />
                        </div>
                      </label>
                      <div>
                        <span className="label flex items-baseline justify-between">
                          Trailing stop: start after a fall from the high of
                          <b className="text-sm text-text num">{mandate.trigger.trailingPct ? `${mandate.trigger.trailingPct}%` : "off"}</b>
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {[0, 10, 20, 30].map((p) => (
                            <button
                              key={p}
                              type="button"
                              className="chip-btn"
                              data-active={(mandate.trigger!.trailingPct ?? 0) === p}
                              onClick={() => set({ trigger: { ...mandate.trigger!, trailingPct: p || undefined } })}
                            >
                              {p ? `${p}%` : "Off"}
                            </button>
                          ))}
                        </div>
                      </div>
                      <span className="block text-[0.7rem] text-faint">
                        Price levels need both the Coingecko pool price and a Jupiter quote past them. The trailing high is the highest hourly Coingecko close since you arm it.
                      </span>
                    </div>
                    <div className="space-y-3">
                      <label className="flex items-start gap-2 text-sm">
                        <input type="checkbox" className="mt-1" checked={!!mandate.trigger.onHolderAlarm} onChange={(e) => set({ trigger: { ...mandate.trigger!, onHolderAlarm: e.target.checked || undefined } })} />
                        <span>
                          Or when the top holders start selling
                          <span className="block text-[0.7rem] text-faint">Their combined share drops past the holder alarm line over seven days.</span>
                        </span>
                      </label>
                      <label className={`flex items-start gap-2 text-sm ${holding.dev ? "" : "opacity-50"}`}>
                        <input
                          type="checkbox"
                          className="mt-1"
                          disabled={!holding.dev}
                          checked={!!mandate.trigger.onDevSell}
                          onChange={(e) => set({ trigger: { ...mandate.trigger!, onDevSell: e.target.checked || undefined } })}
                        />
                        <span>
                          Or when the token&apos;s creator sells
                          <span className="block text-[0.7rem] text-faint">
                            {holding.dev ? (
                              <>
                                Coingecko names {holding.dev.address.slice(0, 4)}…{holding.dev.address.slice(-4)} as the creator wallet, holding <Val v={holding.dev.holdingPct} /> of supply. Fires once its swaps out of
                                this token since you arm it pass $100.
                              </>
                            ) : (
                              "Coingecko names no creator wallet for this token, so this cannot be watched."
                            )}
                          </span>
                        </span>
                      </label>
                      <label className="block">
                        <span className="label">Keep watching for</span>
                        <select className="input" value={mandate.trigger.watchHours} onChange={(e) => set({ trigger: { ...mandate.trigger!, watchHours: Number(e.target.value) } })}>
                          {WATCH.map((w) => (
                            <option key={w.h} value={w.h}>
                              {w.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  </div>
                ) : null}
              </fieldset>
              <div>
                <span className="label">Mode</span>
                <div className="grid grid-cols-2 gap-1 rounded-xl border border-line bg-panel-2 p-1" role="radiogroup" aria-label="Mode">
                  {(["paper", "live"] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      role="radio"
                      aria-checked={mandate.mode === mode}
                      disabled={mode === "live" && !liveEnabled}
                      onClick={() => set({ mode })}
                      className={`rounded-lg px-3 py-2 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                        mandate.mode === mode ? "bg-panel text-text shadow-sm" : "text-muted hover:text-text"
                      }`}
                    >
                      {mode === "paper" ? "Paper (simulated)" : "Live (real swaps)"}
                    </button>
                  ))}
                </div>
                <span className="text-[0.7rem] text-faint">{liveEnabled ? "Live mode asks Phantom to sign every sale." : "Live mode is turned off on this server."}</span>
              </div>
            </div>
            {mandate.mode === "live" ? (
              <div className="mt-4">
                <Banner tone="warn" title="Live mode sells real tokens">
                  Each sale needs your Phantom signature, from the wallet in this report. Steward never holds your key.
                </Banner>
              </div>
            ) : null}
          </section>

          <LadderCard scanId={scanId} holding={holding} limits={{ deadlineHours: mandate.deadlineHours, maxImpactBps: mandate.maxImpactBps, maxParticipationPct: mandate.maxParticipationPct }} />

          {plan ? (
            <section className="card p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 font-semibold">
                  <CalendarClock size={17} className="text-accent" /> Schedule
                </h2>
                <span className="text-xs text-muted">Bars are sales; grey behind them is the usual volume for that hour.</span>
              </div>
              <div className="mt-3">
                <Timeline tranches={plan.tranches} start={new Date().toISOString()} deadline={plan.deadline} profile={holding.profile?.hourlyUsd} />
              </div>
              <button className="btn btn-ghost btn-sm mt-2" onClick={() => setShowTable((x) => !x)} aria-expanded={showTable}>
                <FileText size={13} /> {showTable ? "Hide" : "Show"} {plan.tranches.length === 1 ? "the sale" : `all ${plan.tranches.length} sales`} <ChevronDown size={13} className={showTable ? "rotate-180" : ""} />
              </button>
              {showTable ? (
                <div className="mt-2 max-h-80 overflow-auto rounded-xl border border-line">
                  <table className="table num">
                    <thead className="sticky top-0 bg-panel">
                      <tr>
                        <th>#</th>
                        <th>When</th>
                        <th className="!text-right">Tokens</th>
                        <th className="!text-right">About</th>
                        <th className="!text-right">Est. impact</th>
                      </tr>
                    </thead>
                    <tbody>
                      {plan.tranches.map((t) => (
                        <tr key={t.index}>
                          <td className="text-faint">{t.index + 1}</td>
                          <td>{utc(t.at)}</td>
                          <td className="text-right">{formatValue(t.sizeTokens, "tokens")}</td>
                          <td className="text-right">{formatValue(t.sizeTokens * price, "usd")}</td>
                          <td className="text-right">{formatValue(t.expectedImpactBps / 100, "pct")}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </section>
          ) : null}
        </div>

        <aside className="space-y-4 lg:sticky lg:top-20">
          <div className="card overflow-hidden">
            <div className="border-b border-line bg-panel-2 px-5 py-3.5">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold">Your plan</h2>
                {planning ? (
                  <span className="inline-flex items-center gap-1.5 text-xs text-muted">
                    <Spinner size={12} /> updating
                  </span>
                ) : (
                  <Badge tone={mandate.mode === "live" ? "warn" : "accent"}>{mandate.mode === "live" ? "Live" : "Paper"}</Badge>
                )}
              </div>
              <p className="mt-1 text-xs text-muted">{describe(mandate, holding.symbol)}.</p>
            </div>
            <div className={`space-y-4 p-5 transition-opacity ${planning ? "opacity-60" : ""}`}>
              {plan ? (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <div className="text-[0.7rem] text-faint">Sales</div>
                      <div className="text-xl font-semibold num">{plan.tranches.length}</div>
                    </div>
                    <div>
                      <div className="text-[0.7rem] text-faint">Expected proceeds</div>
                      <div className="text-xl font-semibold num">{formatValue(estProceeds, "usd")}</div>
                    </div>
                    <div>
                      <div className="text-[0.7rem] text-faint">Avg price impact</div>
                      <div className="text-sm font-semibold num">{formatValue(avgImpact / 100, "pct")}</div>
                    </div>
                    <div>
                      <div className="text-[0.7rem] text-faint">First sale</div>
                      <div className="text-sm font-semibold num">{plan.tranches[0] ? utc(plan.tranches[0].at).slice(5) : "none"}</div>
                    </div>
                  </div>
                  <div>
                    <div className="mb-1 flex justify-between text-xs">
                      <span className="text-muted">Covered by the deadline</span>
                      <span className={`font-semibold num ${coverage < 99.5 ? "text-warn" : "text-good"}`}>{formatValue(coverage, "pct")}</span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-panel-3">
                      <div className={`h-full rounded-full ${coverage < 99.5 ? "bg-warn" : "bg-good"}`} style={{ width: `${Math.min(100, coverage)}%` }} />
                    </div>
                  </div>
                  {plan.shortfallTokens > 0 ? (
                    <Banner tone="warn" title="Not enough time for these limits">
                      {formatValue(plan.shortfallTokens, "tokens")} {holding.symbol} would be left at the deadline. Give it more time or allow a bigger share of volume.
                    </Banner>
                  ) : null}
                  {volumeCheck?.note ? (
                    volumeCheck.status === "flag" ? (
                      <Banner tone="warn" title="Volume capped">
                        <Grounded text={volumeCheck.note.text} values={volumeCheck.note.values} />
                      </Banner>
                    ) : (
                      <p className="text-[0.7rem] text-faint">
                        <Grounded text={volumeCheck.note.text} values={volumeCheck.note.values} />
                      </p>
                    )
                  ) : null}
                  {plan.tranches.length === 0 ? <Banner tone="bad" title="No sales fit these limits">Volume is too thin. Loosen a limit or extend the deadline.</Banner> : null}
                </>
              ) : (
                <div className="space-y-2">
                  <div className="skeleton h-6 w-1/2" />
                  <div className="skeleton h-4 w-3/4" />
                  <div className="skeleton h-4 w-2/3" />
                </div>
              )}
              {mandate.trigger && plan && plan.tranches.length > 0 ? (
                <Banner tone="info" title="Armed, not selling yet">
                  These numbers show the plan if the trigger fired now. When it fires, Steward plans again at that moment's price.
                </Banner>
              ) : null}
              {error ? <Banner tone="bad">{error}</Banner> : null}
              <button className={`btn btn-lg w-full ${mandate.mode === "live" ? "btn-solid-danger" : "btn-primary"}`} onClick={confirm} disabled={!!busy || planning || !plan || plan.tranches.length === 0}>
                {busy === "confirm" ? <Spinner /> : <Rocket size={16} />} {busy === "confirm" ? "Starting" : `${mandate.trigger ? "Arm" : "Start"} ${mandate.mode === "live" ? "live" : "paper"} exit`}
                {busy !== "confirm" ? <ArrowRight size={16} /> : null}
              </button>
              <p className="text-center text-[0.7rem] text-faint">
                Every sale passes eight safety checks first. You can pause or stop at any time.
              </p>
              {obfuscation ? (
                <p className="text-center text-[0.7rem] text-faint">When the run starts, each sale moves 7 to 12 minutes from its planned hour and its size varies by up to 10%, within the same limits, so its timing is hard to predict.</p>
              ) : null}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
