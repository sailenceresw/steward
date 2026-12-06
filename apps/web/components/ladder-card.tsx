"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Layers, Plus, Rocket, X } from "lucide-react";
import { formatValue, type HoldingReport, type Mandate } from "@steward/core";
import { saveRunToken } from "@/lib/run-token";
import { Banner, Spinner } from "./ui";

type Rung = { multiple: number; sellPct: number };

const START: Rung[] = [
  { multiple: 1.5, sellPct: 25 },
  { multiple: 2, sellPct: 25 },
  { multiple: 3, sellPct: 25 },
];
const WATCH = [
  { h: 168, label: "1 week" },
  { h: 336, label: "2 weeks" },
  { h: 720, label: "30 days" },
];

/**
 * A take-profit ladder: several armed paper runs, each selling its own share of the position once
 * the price clears its level. The levels are typed as multiples of today's report price.
 */
export function LadderCard({ scanId, holding, limits }: { scanId: string; holding: HoldingReport; limits: Pick<Mandate, "deadlineHours" | "maxImpactBps" | "maxParticipationPct"> }) {
  const router = useRouter();
  const price = holding.values.price.value as number;
  const [rungs, setRungs] = useState<Rung[]>(START);
  const [stopPct, setStopPct] = useState<number | null>(30);
  const [watchHours, setWatchHours] = useState(336);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const total = rungs.reduce((a, r) => a + r.sellPct, 0);
  const ordered = rungs.every((r, i) => r.multiple > 1 && (i === 0 || r.multiple > rungs[i - 1].multiple));
  const valid = rungs.length > 0 && total > 0 && total <= 100 && ordered && rungs.every((r) => r.sellPct > 0);
  const edit = (i: number, patch: Partial<Rung>) => setRungs((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  async function arm() {
    setBusy(true);
    setError(null);
    try {
      const body = {
        scanId,
        mint: holding.mint,
        rungs: rungs.map((r) => ({ priceAboveUsd: Number((price * r.multiple).toPrecision(6)), sellPct: r.sellPct })),
        ...(stopPct ? { stopBelowUsd: Number((price * (1 - stopPct / 100)).toPrecision(6)) } : {}),
        watchHours,
        ...limits,
      };
      const res = await fetch("/api/ladder", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const j = await res.json();
      if (!res.ok || j.error) throw new Error(j.error ?? `HTTP ${res.status}`);
      for (const id of j.runIds as string[]) saveRunToken(id, j.ownerToken);
      router.push(`/exit/${j.groupId}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <section className="card p-5">
      <h2 className="flex items-center gap-2 font-semibold">
        <Layers size={17} className="text-accent" /> Take-profit ladder
        <span className="text-xs font-normal text-faint">optional</span>
      </h2>
      <p className="mt-1 text-sm text-muted">
        Sell in steps on the way up. Each rung is its own armed paper exit that sells its share of your {holding.symbol} once both the Coingecko pool price and a Jupiter quote clear its level. They use the limits above.
      </p>

      <div className="mt-4 overflow-x-auto rounded-xl border border-line">
        <table className="table num">
          <thead>
            <tr>
              <th>Rung</th>
              <th>At</th>
              <th className="!text-right">Price</th>
              <th>Sell</th>
              <th className="!text-right">Tokens</th>
              <th aria-label="Remove" />
            </tr>
          </thead>
          <tbody>
            {rungs.map((r, i) => (
              <tr key={i}>
                <td className="text-faint">{i + 1}</td>
                <td>
                  <label className="flex items-center gap-1">
                    <input
                      className="input w-20 py-1 text-sm"
                      type="number"
                      step="0.1"
                      min={1.05}
                      value={r.multiple}
                      aria-label={`Rung ${i + 1} multiple of today's price`}
                      onChange={(e) => edit(i, { multiple: Number(e.target.value) || 0 })}
                    />
                    <span className="text-xs text-faint">x</span>
                  </label>
                </td>
                <td className="text-right">{formatValue(price * r.multiple, "price")}</td>
                <td>
                  <label className="flex items-center gap-1">
                    <input
                      className="input w-20 py-1 text-sm"
                      type="number"
                      step="5"
                      min={1}
                      max={100}
                      value={r.sellPct}
                      aria-label={`Rung ${i + 1} share to sell`}
                      onChange={(e) => edit(i, { sellPct: Number(e.target.value) || 0 })}
                    />
                    <span className="text-xs text-faint">%</span>
                  </label>
                </td>
                <td className="text-right">{formatValue((holding.values.balance.value as number) * (r.sellPct / 100), "tokens")}</td>
                <td>
                  <button type="button" className="btn btn-ghost btn-sm" aria-label={`Remove rung ${i + 1}`} disabled={rungs.length === 1} onClick={() => setRungs((rs) => rs.filter((_, j) => j !== i))}>
                    <X size={13} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
        <button
          type="button"
          className="btn btn-sm"
          disabled={rungs.length >= 6}
          onClick={() => setRungs((rs) => [...rs, { multiple: Number(((rs.at(-1)?.multiple ?? 1) + 1).toFixed(1)), sellPct: Math.max(0, Math.min(25, 100 - total)) || 10 }])}
        >
          <Plus size={13} /> Add a rung
        </button>
        <span className={total > 100 ? "text-bad" : "text-muted"}>Rungs sell {formatValue(total, "pct")} of the position in total.</span>
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div>
          <span className="label flex items-baseline justify-between">
            Stop on every rung <b className="text-sm text-text num">{stopPct ? `-${stopPct}% · ${formatValue(price * (1 - stopPct / 100), "price")}` : "off"}</b>
          </span>
          <div className="flex flex-wrap gap-1.5">
            {[null, 20, 30, 50].map((p) => (
              <button key={String(p)} type="button" className="chip-btn" data-active={stopPct === p} onClick={() => setStopPct(p)}>
                {p ? `-${p}%` : "Off"}
              </button>
            ))}
          </div>
          <span className="text-[0.7rem] text-faint">If the price falls this far first, every rung that has not fired sells its share.</span>
        </div>
        <label className="block">
          <span className="label">Keep watching for</span>
          <select className="input" value={watchHours} onChange={(e) => setWatchHours(Number(e.target.value))}>
            {WATCH.map((w) => (
              <option key={w.h} value={w.h}>
                {w.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {!ordered ? (
        <p className="mt-3 text-xs text-warn">Each rung must sit above today&apos;s price and above the rung before it.</p>
      ) : null}
      {error ? (
        <div className="mt-3">
          <Banner tone="bad">{error}</Banner>
        </div>
      ) : null}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button className="btn btn-primary" disabled={busy || !valid} onClick={arm}>
          {busy ? <Spinner size={15} /> : <Rocket size={15} />} Arm {rungs.length} paper {rungs.length === 1 ? "rung" : "rungs"}
        </button>
        <span className="text-xs text-faint">Each sale still passes all eight checks. Ladders run in paper mode.</span>
      </div>
    </section>
  );
}
