"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatValue, type ExitPlan, type HoldingReport, type Mandate } from "@steward/core";
import { saveRunToken } from "@/lib/run-token";
import { Timeline } from "./timeline";
import { Val } from "./val";

const EXAMPLES = [
  "get out of {S} within 3 days, never lose more than 2% to impact",
  "sell half my {S} over the next 48 hours, max 1% slippage, no more than 5% of volume",
  "exit {S} by end of week but not below $X",
];

type IntentResponse =
  | { kind: "mandate"; mandate: Mandate; defaultsUsed: string[]; by: string; error?: string }
  | { kind: "question"; question: string; by: string; error?: string };

export function PlanView({ scanId, holding, liveEnabled }: { scanId: string; holding: HoldingReport; liveEnabled: boolean }) {
  const router = useRouter();
  const [rule, setRule] = useState(EXAMPLES[0].replace("{S}", holding.symbol));
  const [busy, setBusy] = useState<string | null>(null);
  const [intent, setIntent] = useState<IntentResponse | null>(null);
  const [mandate, setMandate] = useState<Mandate | null>(null);
  const [plan, setPlan] = useState<ExitPlan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const v = holding.values;

  async function call(url: string, body: unknown) {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json();
    if (!r.ok || j.error) throw new Error(j.error ?? `HTTP ${r.status}`);
    return j;
  }

  async function parse() {
    setBusy("parse");
    setError(null);
    setPlan(null);
    try {
      const r: IntentResponse = await call("/api/intent", { text: rule, scanId, mint: holding.mint });
      setIntent(r);
      if (r.kind === "mandate") {
        setMandate(r.mandate);
        await preview(r.mandate);
      } else setMandate(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function preview(m: Mandate) {
    setBusy("preview");
    setError(null);
    try {
      const r = await call("/api/plan/preview", { scanId, mandate: m });
      setPlan(r.plan);
    } catch (e) {
      setPlan(null);
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function confirm() {
    if (!mandate) return;
    setBusy("confirm");
    setError(null);
    try {
      const r = await call("/api/runs", { scanId, mandate, ruleText: rule, parsedBy: intent?.by ?? "user" });
      saveRunToken(r.runId, r.ownerToken);
      router.push(`/run/${r.runId}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  }

  const set = (patch: Partial<Mandate>) => {
    if (!mandate) return;
    const m = { ...mandate, ...patch };
    setMandate(m);
    setPlan(null);
  };

  const price = v.price.value;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold">Plan an exit: {holding.symbol}</h1>
        <p className="text-sm text-muted">
          Position <Val v={v.balance} /> tokens, marked <Val v={v.marked} />, realisable now <Val v={v.realisable} />, clean exit in{" "}
          <Val v={v.daysToExit} fallback="n/a" /> at the report's limits.
        </p>
      </div>

      <div className="card space-y-3 p-5">
        <label className="text-sm font-semibold" htmlFor="rule">
          Your rule, in plain English
        </label>
        <textarea id="rule" className="input min-h-20" value={rule} onChange={(e) => setRule(e.target.value)} />
        <div className="flex flex-wrap gap-2 text-xs">
          {EXAMPLES.map((ex) => (
            <button key={ex} className="chip bg-panel-2 text-muted hover:text-text" onClick={() => setRule(ex.replace("{S}", holding.symbol).replace("$X", formatValue(price * 0.8, "price")))}>
              {ex.replace("{S}", holding.symbol).replace("$X", formatValue(price * 0.8, "price"))}
            </button>
          ))}
        </div>
        <button className="btn btn-primary" onClick={parse} disabled={!!busy || !rule.trim()}>
          {busy === "parse" ? "Reading the rule…" : "Turn into a plan"}
        </button>
        {intent?.error ? <p className="text-xs text-warn">{intent.error}</p> : null}
        {intent?.kind === "question" ? <div className="rounded-lg bg-warn-soft p-3 text-sm text-warn">{intent.question}</div> : null}
      </div>

      {mandate ? (
        <div className="card space-y-4 p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Check the parsed rule</h2>
            <span className="chip bg-panel-2 text-muted">{intent?.by === "claude" ? "Parsed by the intent agent" : "Parsed by the rule parser"}</span>
          </div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
            <label className="text-xs text-muted">
              Sell (% of position)
              <input className="input mt-1" type="number" min={1} max={100} value={Math.round(mandate.sellFraction * 1000) / 10} onChange={(e) => set({ sellFraction: Number(e.target.value) / 100 })} />
            </label>
            <label className="text-xs text-muted">
              Deadline (hours)
              <input className="input mt-1" type="number" min={1} max={720} value={mandate.deadlineHours} onChange={(e) => set({ deadlineHours: Number(e.target.value) })} />
            </label>
            <label className="text-xs text-muted">
              Max impact (bps)
              <input className="input mt-1" type="number" min={5} max={2000} value={mandate.maxImpactBps} onChange={(e) => set({ maxImpactBps: Number(e.target.value) })} />
            </label>
            <label className="text-xs text-muted">
              Max % of hourly volume
              <input className="input mt-1" type="number" min={1} max={50} value={mandate.maxParticipationPct} onChange={(e) => set({ maxParticipationPct: Number(e.target.value) })} />
            </label>
            <label className="text-xs text-muted">
              Price floor (USD)
              <input
                className="input mt-1"
                type="number"
                step="any"
                min={0}
                value={mandate.minPriceUsd ?? ""}
                placeholder="none"
                onChange={(e) => set({ minPriceUsd: e.target.value ? Number(e.target.value) : undefined })}
              />
            </label>
            <label className="text-xs text-muted">
              Mode
              <select className="input mt-1" value={mandate.mode} onChange={(e) => set({ mode: e.target.value as "paper" | "live" })}>
                <option value="paper">Paper</option>
                <option value="live" disabled={!liveEnabled}>
                  Live{liveEnabled ? "" : " (off on this server)"}
                </option>
              </select>
            </label>
          </div>
          {intent?.kind === "mandate" && intent.defaultsUsed.length ? (
            <p className="text-xs text-muted">Defaults used for: {intent.defaultsUsed.join(", ")}. Change them above if needed.</p>
          ) : null}
          {mandate.mode === "live" ? (
            <p className="rounded-lg bg-warn-soft p-3 text-xs text-warn">
              Live mode sells real tokens. Each tranche needs your Phantom signature, and the connected wallet must be the wallet in this report.
            </p>
          ) : null}
          <button className="btn" onClick={() => preview(mandate)} disabled={!!busy}>
            {busy === "preview" ? "Planning…" : "Update plan"}
          </button>
        </div>
      ) : null}

      {plan && mandate ? (
        <div className="card space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold">
              {plan.tranches.length} tranches, {formatValue(plan.plannedTokens, "tokens")} of {formatValue(plan.targetTokens, "tokens")} tokens
            </h2>
            <span className="text-xs text-muted">
              Each tranche is the smaller of the impact-capped size ({formatValue(plan.impactCapTokens, "tokens")} tokens) and {formatValue(mandate.maxParticipationPct, "pct")} of that hour's usual volume.
            </span>
          </div>
          {plan.shortfallTokens > 0 ? (
            <div className="rounded-lg bg-warn-soft p-3 text-sm text-warn">
              The deadline is too tight for these limits: {formatValue(plan.shortfallTokens, "tokens")} tokens ({formatValue((100 * plan.shortfallTokens) / plan.targetTokens, "pct")}) would be left. Extend the deadline or raise a limit.
            </div>
          ) : null}
          <Timeline tranches={plan.tranches} start={new Date().toISOString()} deadline={plan.deadline} profile={holding.profile?.hourlyUsd} />
          <div className="max-h-72 overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-panel text-left text-xs text-muted">
                <tr>
                  <th className="py-1 font-medium">#</th>
                  <th className="py-1 font-medium">When (UTC)</th>
                  <th className="py-1 text-right font-medium">Tokens</th>
                  <th className="py-1 text-right font-medium">About</th>
                  <th className="py-1 text-right font-medium">Est. impact</th>
                </tr>
              </thead>
              <tbody className="num">
                {plan.tranches.map((t) => (
                  <tr key={t.index} className="border-t border-line">
                    <td className="py-1">{t.index + 1}</td>
                    <td className="py-1">{t.at.slice(0, 16).replace("T", " ")}</td>
                    <td className="py-1 text-right">{formatValue(t.sizeTokens, "tokens")}</td>
                    <td className="py-1 text-right">{formatValue(t.sizeTokens * price, "usd")}</td>
                    <td className="py-1 text-right">{formatValue(t.expectedImpactBps, "bps")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button className="btn btn-primary" onClick={confirm} disabled={!!busy || plan.tranches.length === 0}>
            {busy === "confirm" ? "Starting…" : `Confirm rule and start ${mandate.mode} run`}
          </button>
        </div>
      ) : null}

      {error ? <div className="rounded-lg bg-bad-soft p-3 text-sm text-bad">{error}</div> : null}
    </div>
  );
}
