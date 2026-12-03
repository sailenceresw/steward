"use client";

import { useWallet } from "@solana/wallet-adapter-react";
import { VersionedTransaction } from "@solana/web3.js";
import { useCallback, useEffect, useState } from "react";
import { formatValue, type RunState, type Sourced } from "@steward/core";
import { loadRunToken } from "@/lib/run-token";
import { Timeline } from "./timeline";
import { Grounded, Val } from "./val";
import { WalletButton } from "./wallet-button";

const b64ToBytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const bytesToB64 = (bytes: Uint8Array) => {
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
};

const STATUS_CHIP: Record<string, string> = {
  pending: "bg-panel-2 text-muted",
  blocked: "bg-warn-soft text-warn",
  awaiting_signature: "bg-warn-soft text-warn",
  filled: "bg-good-soft text-good",
  skipped: "bg-bad-soft text-bad",
};

function byLabel(values: Sourced<unknown>[] | undefined, label: string) {
  return values?.find((v) => v.label === label) ?? null;
}

export function RunView({ initial, liveEnabled }: { initial: RunState; liveEnabled: boolean }) {
  const [s, setS] = useState<RunState>(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [auto, setAuto] = useState(false);
  const [summary, setSummary] = useState<{ text: string; by: string; values: Sourced<unknown>[] } | null>(null);
  const wallet = useWallet();
  const id = s.runId;
  // Read after mount: localStorage does not exist during the server render.
  const [token, setToken] = useState<string | null>(null);
  useEffect(() => setToken(loadRunToken(id)), [id]);
  const canControl = !s.ownerTokenHash || !!token;

  const refresh = useCallback(async () => {
    const r = await fetch(`/api/runs/${id}`).then((r) => r.json());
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
  const status = s.finished ? `Finished: ${s.finished.reason}` : s.killSwitch ? "Kill switch on" : s.pendingSignature ? "Waiting for signature" : s.paused ? "Paused" : "Running";
  const alarmPause = s.paused && s.guardLog.some((g) => !g.result.pass && g.result.guard === "holderAlarm");
  const blocks = [...s.guardLog].reverse();
  const evidence = [...(ctx.evidence ?? []), ...s.fills.flatMap((f) => f.values ?? []), ...s.proposals.flatMap((p: any) => p.values ?? [])];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold">
            {ctx.symbol} exit <span className={`chip ml-2 align-middle ${m.mode === "live" ? "bg-warn-soft text-warn" : "bg-accent-soft text-accent"}`}>{m.mode}</span>
          </h1>
          <p className="text-sm text-muted">“{s.ruleText}”</p>
          <p className="mt-1 text-xs text-muted">
            Sell {formatValue(m.sellFraction * 100, "pct")} within {m.deadlineHours} h · impact cap {formatValue(m.maxImpactBps, "bps")} · {formatValue(m.maxParticipationPct, "pct")} of volume
            {m.minPriceUsd ? ` · floor ${formatValue(m.minPriceUsd, "price")}` : ""} · deadline {s.plan.deadline.slice(0, 16).replace("T", " ")} UTC
          </p>
        </div>
        <span className={`chip text-sm ${s.finished ? "bg-panel-2 text-muted" : s.killSwitch || s.paused ? "bg-warn-soft text-warn" : "bg-good-soft text-good"}`}>{status}</span>
      </div>

      <div className="grid gap-4 sm:grid-cols-4">
        <div className="card p-4">
          <div className="text-xs text-muted">Sold</div>
          <div className="mt-1 text-xl font-semibold num">{formatValue(s.soldTokens, "tokens")}</div>
          <div className="mt-2 h-1.5 rounded bg-panel-2">
            <div className="h-1.5 rounded bg-good" style={{ width: `${Math.min(100, pct)}%` }} />
          </div>
          <div className="mt-1 text-xs text-muted num">{formatValue(pct, "pct")} of {formatValue(s.plan.targetTokens, "tokens")}</div>
        </div>
        <div className="card p-4">
          <div className="text-xs text-muted">Proceeds</div>
          <div className="mt-1 text-xl font-semibold num">{formatValue(s.proceedsUsd, "usd")}</div>
          <div className="text-xs text-muted">{s.fills.length} fills</div>
        </div>
        <div className="card p-4">
          <div className="text-xs text-muted">Avg fill vs market</div>
          <div className="mt-1 text-xl font-semibold num">
            {(() => {
              const b = s.fills.filter((f) => f.benchmark);
              return b.length ? formatValue(b.reduce((x, f) => x + f.benchmark!.bps, 0) / b.length, "bps") : "n/a";
            })()}
          </div>
          <div className="text-xs text-muted">against same-minute pool VWAP</div>
        </div>
        <div className="card p-4">
          <div className="text-xs text-muted">Guard blocks</div>
          <div className="mt-1 text-xl font-semibold num">{s.guardLog.filter((g) => !g.result.pass).length}</div>
          <div className="text-xs text-muted">{s.tranches.filter((t) => t.status === "skipped").length} skipped</div>
        </div>
      </div>

      {!canControl ? (
        <div className="card p-4 text-sm text-muted">
          This run was started in another browser. You can follow it here, but only that browser can run tranches, sign, or use the kill switch.
        </div>
      ) : (
      <div className="card flex flex-wrap items-center gap-2 p-4">
        <button className="btn btn-primary" disabled={!!busy || !!s.finished} onClick={() => post("/tick", { force: false }, "tick")}>
          {busy === "tick" ? "Ticking…" : "Run due tranches"}
        </button>
        <button className="btn" disabled={!!busy || !!s.finished || !!s.pendingSignature} onClick={() => post("/tick", { force: true }, "force")} title="Runs the next tranche now instead of waiting for its hour">
          {busy === "force" ? "Running…" : "Run next tranche now"}
        </button>
        {s.killSwitch ? (
          <button className="btn" disabled={!!busy} onClick={() => post("/control", { action: "resume" }, "resume")}>Release kill switch</button>
        ) : (
          <button className="btn btn-danger" disabled={!!busy || !!s.finished} onClick={() => post("/control", { action: "kill" }, "kill")}>Kill switch</button>
        )}
        {alarmPause && !s.alarmAcknowledged ? (
          <button className="btn" disabled={!!busy} onClick={() => post("/control", { action: "ack_alarm" }, "ack")}>Acknowledge holder alarm</button>
        ) : null}
        {!s.finished ? (
          <button className="btn" disabled={!!busy} onClick={() => post("/control", { action: "finish" }, "finish")}>End run</button>
        ) : null}
        <label className="ml-auto flex items-center gap-2 text-sm text-muted">
          <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Tick every minute while open
        </label>
      </div>
      )}

      {canControl && m.mode === "live" && s.pendingSignature ? (
        <div className="card space-y-3 border-warn p-4">
          <p className="text-sm">
            Tranche {s.pendingSignature.trancheIndex + 1} passed every guard. Sign it in Phantom to sell {formatValue(s.pendingSignature.sizeTokens, "tokens")} {ctx.symbol}. The transaction comes from Jupiter and
            Steward never holds your key.
          </p>
          <div className="flex flex-wrap gap-2">
            <WalletButton />
            <button className="btn btn-primary" disabled={!!busy || !liveEnabled} onClick={signLive}>
              {busy === "prepare" ? "Checking guards…" : busy === "sign" ? "Waiting for Phantom…" : busy === "send" ? "Landing swap…" : "Sign and send"}
            </button>
            <button className="btn" disabled={!!busy} onClick={() => post("/control", { action: "cancel_signature" }, "cancel")}>Skip for now</button>
          </div>
        </div>
      ) : null}

      {note ? <div className="rounded-lg bg-panel-2 p-3 text-sm text-muted">{note}</div> : null}
      {error ? <div className="rounded-lg bg-bad-soft p-3 text-sm text-bad">{error}</div> : null}

      <div className="card p-4">
        <Timeline tranches={s.tranches} start={s.createdAt ?? s.tranches[0]?.at} deadline={s.plan.deadline} profile={ctx.profileHourlyUsd} />
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full min-w-[820px] text-sm">
          <thead className="border-b border-line text-left text-xs text-muted">
            <tr>
              <th className="p-3 font-medium">#</th>
              <th className="p-3 font-medium">Scheduled (UTC)</th>
              <th className="p-3 text-right font-medium">Planned</th>
              <th className="p-3 font-medium">Status</th>
              <th className="p-3 text-right font-medium">Sold</th>
              <th className="p-3 text-right font-medium">Received</th>
              <th className="p-3 text-right font-medium">Fill vs market</th>
              <th className="p-3 text-right font-medium">Impact est. / actual</th>
            </tr>
          </thead>
          <tbody className="num">
            {s.tranches.map((t) => {
              const f = t.fill;
              return (
                <tr key={t.index} className="border-b border-line">
                  <td className="p-3">{t.index + 1}</td>
                  <td className="p-3">
                    {t.at.slice(0, 16).replace("T", " ")}
                    {t.early ? <span className="chip ml-2 bg-panel-2 text-muted">run early</span> : null}
                  </td>
                  <td className="p-3 text-right">{formatValue(t.plannedTokens, "tokens")}</td>
                  <td className="p-3">
                    <span className={`chip ${STATUS_CHIP[t.status]}`}>{t.status.replace("_", " ")}</span>
                    {t.retries ? <span className="ml-1 text-xs text-muted">{t.retries} tries</span> : null}
                  </td>
                  <td className="p-3 text-right">{f ? <Val v={byLabel(f.values, "Tokens sold")} /> : ""}</td>
                  <td className="p-3 text-right">{f ? <Val v={byLabel(f.values, "USD received")} /> : ""}</td>
                  <td className={`p-3 text-right ${f?.benchmark ? (f.benchmark.bps >= 0 ? "text-good" : "text-warn") : ""}`}>
                    {f ? (
                      f.benchmark ? (
                        <>
                          <Val v={f.values?.find((x) => x.label?.startsWith("Fill vs market")) ?? null} />
                          <span className="ml-1 text-[0.65rem] text-muted">
                            {f.benchmark.windowSeconds <= 120 ? "1m" : `${Math.round(f.benchmark.windowSeconds / 60)}m`}
                          </span>
                        </>
                      ) : (
                        <span className="text-xs text-muted">no trades in window</span>
                      )
                    ) : (
                      ""
                    )}
                  </td>
                  <td className="p-3 text-right">
                    {f ? (
                      <>
                        <Val v={byLabel(f.values, "Planned impact")} /> / <Val v={byLabel(f.values, "Realised impact")} />
                      </>
                    ) : (
                      formatValue(t.expectedImpactBps, "bps")
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <div className="card p-4">
          <h2 className="text-sm font-semibold">Guard chain decisions</h2>
          <p className="text-xs text-muted">killSwitch → deadline → priceGap (Jupiter vs Coingecko, 200 bps) → minPrice → impactCap → participationCap → holderAlarm</p>
          <ul className="mt-3 max-h-96 space-y-3 overflow-auto text-sm">
            {blocks.length === 0 ? <li className="text-muted">No tranche has been checked yet.</li> : null}
            {blocks.map((g, i) => (
              <li key={i} className="border-t border-line pt-2">
                <div className="flex items-center gap-2">
                  <span className={`chip ${g.result.pass ? "bg-good-soft text-good" : "bg-bad-soft text-bad"}`}>{g.result.pass ? "passed" : `blocked: ${(g.result as any).guard}`}</span>
                  <span className="text-xs text-muted">tranche {g.trancheIndex + 1} · {g.at.slice(11, 19)} UTC{g.skipped ? " · skipped, size carried forward" : ""}</span>
                </div>
                {!g.result.pass ? <p className="mt-1 text-xs">{(g.result as any).reason}</p> : null}
                <div className="mt-1 flex flex-wrap gap-1">
                  {g.trail.map((x) => (
                    <span key={x.guard} title={x.detail} className={`chip ${x.pass ? "bg-panel-2 text-muted" : "bg-bad-soft text-bad"}`}>
                      {x.guard}
                    </span>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </div>
        <div className="card p-4">
          <h2 className="text-sm font-semibold">Supervisor proposals</h2>
          <p className="text-xs text-muted">A proposal can only tighten limits or shrink a tranche. The guard chain runs after it.</p>
          <ul className="mt-3 max-h-96 space-y-3 overflow-auto text-sm">
            {s.proposals.length === 0 ? <li className="text-muted">No ticks yet.</li> : null}
            {[...s.proposals].reverse().map((p: any, i) => (
              <li key={i} className="border-t border-line pt-2">
                <div className="flex items-center gap-2">
                  <span className="chip bg-accent-soft text-accent">{p.proposal.action}</span>
                  <span className="text-xs text-muted">
                    {p.by === "claude" ? "supervisor agent" : "rules"} · tranche {p.trancheIndex + 1} · {p.at.slice(11, 19)} UTC
                  </span>
                </div>
                <p className="mt-1 text-xs">
                  <Grounded text={p.proposal.reason} values={evidence} />
                </p>
                <p className="text-xs text-muted">
                  Applied size {formatValue(p.applied.sizeTokens, "tokens")}, impact cap {formatValue(p.applied.effectiveMaxImpactBps, "bps")}
                  {p.applied.notes.length ? ` · ${p.applied.notes.join("; ")}` : ""}
                  {p.rejected ? ` · model output rejected: ${p.rejected}` : ""}
                </p>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="card p-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">Fill report</h2>
          <button className="btn" onClick={writeSummary} disabled={!!busy}>
            {busy === "narrate" ? "Writing…" : "Write summary"}
          </button>
        </div>
        {summary ? (
          <p className="mt-2 text-sm leading-relaxed">
            <Grounded text={summary.text} values={summary.values} />
            <span className="ml-2 chip bg-panel-2 text-muted">{summary.by === "claude" ? "Narrator agent, grounding checked" : "Template"}</span>
          </p>
        ) : (
          <p className="mt-2 text-sm text-muted">Paper fills use the live Jupiter quote at the moment the tranche runs. Each fill is scored in bps against the volume-weighted price of pool trades in the same minute.</p>
        )}
      </div>
    </div>
  );
}
