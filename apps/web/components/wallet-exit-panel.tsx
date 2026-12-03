"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowRight, Boxes, Rocket } from "lucide-react";
import { formatValue, type ExitReport } from "@steward/core";
import type { WalletExitPreview } from "@steward/engine";
import { saveRunToken } from "@/lib/run-token";
import { Panel } from "./desk";
import { Badge, Spinner, TokenAvatar, plural } from "./ui";

const DEADLINES = [
  { h: 24, label: "1 day" },
  { h: 72, label: "3 days" },
  { h: 168, label: "1 week" },
];

/** Plan one exit across many tokens of a report: which first, by when, and what it should bring in. */
export function WalletExitPanel({ report }: { report: ExitReport }) {
  const router = useRouter();
  const plannable = useMemo(() => report.holdings.filter((h) => h.curve && h.poolAddress), [report]);
  const [open, setOpen] = useState(false);
  const [mints, setMints] = useState<Set<string>>(() => new Set(plannable.map((h) => h.mint)));
  const [deadlineHours, setDeadline] = useState(72);
  const [sellFraction, setSell] = useState(1);
  const [maxImpactBps, setImpact] = useState(report.params.maxImpactBps);
  const [maxParticipationPct, setVolume] = useState(report.params.maxParticipationPct);
  const [preview, setPreview] = useState<WalletExitPreview | null>(null);
  const [busy, setBusy] = useState<"preview" | "start" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const body = useMemo(
    () => ({ scanId: report.scanId, mints: [...mints], deadlineHours, sellFraction, maxImpactBps, maxParticipationPct }),
    [report.scanId, mints, deadlineHours, sellFraction, maxImpactBps, maxParticipationPct],
  );

  useEffect(() => {
    if (!open) return;
    if (mints.size === 0) return setPreview(null);
    const t = setTimeout(async () => {
      setBusy("preview");
      setError(null);
      try {
        const r = await fetch("/api/wallet-exit/preview", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());
        if (r.error) throw new Error(r.error);
        setPreview(r);
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setBusy(null);
      }
    }, 400);
    return () => clearTimeout(t);
  }, [open, body, mints.size]);

  async function start() {
    setBusy("start");
    setError(null);
    try {
      const r = await fetch("/api/wallet-exit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());
      if (r.error) throw new Error(r.error);
      for (const id of r.runIds as string[]) saveRunToken(id, r.ownerToken);
      router.push(`/exit/${r.groupId}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  }

  const toggle = (m: string) =>
    setMints((s) => {
      const n = new Set(s);
      if (n.has(m)) n.delete(m);
      else n.add(m);
      return n;
    });

  if (plannable.length < 2) return null;

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className="card card-hover glow-ring group flex w-full items-center justify-between gap-4 p-4 text-left sm:p-5">
        <span className="flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-md border border-line bg-panel-2 text-accent">
            <Boxes size={18} />
          </span>
          <span>
            <span className="block font-semibold">Exit the whole wallet</span>
            <span className="block text-sm text-muted">
              One plan for {plural(plannable.length, "token")}: urgent ones first, slow ones early, one deadline. Paper mode.
            </span>
          </span>
        </span>
        <span className="btn btn-primary">
          Plan it <ArrowRight size={15} />
        </span>
      </button>
    );
  }

  return (
    <Panel
      title="Whole-wallet exit"
      icon={<Boxes size={13} />}
      className="glow-ring"
      right={busy === "preview" ? <Spinner size={13} className="text-muted" /> : <span className="font-mono text-[0.65rem] uppercase tracking-wider text-faint">paper · one owner</span>}
    >
      <div className="space-y-4 p-4 sm:p-5">
        <div>
          <div className="label">Tokens to exit</div>
          <div className="flex flex-wrap gap-2">
            {plannable.map((h) => (
              <button key={h.mint} className="chip-btn gap-2" data-active={mints.has(h.mint)} onClick={() => toggle(h.mint)} aria-pressed={mints.has(h.mint)}>
                <TokenAvatar symbol={h.symbol} mint={h.mint} size={18} /> {h.symbol}
              </button>
            ))}
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <div className="label">Finish within</div>
            <div className="flex gap-1.5">
              {DEADLINES.map((d) => (
                <button key={d.h} className="chip-btn" data-active={deadlineHours === d.h} onClick={() => setDeadline(d.h)}>
                  {d.label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="label">How much of each</div>
            <div className="flex gap-1.5">
              {[1, 0.5].map((f) => (
                <button key={f} className="chip-btn" data-active={sellFraction === f} onClick={() => setSell(f)}>
                  {f === 1 ? "All" : "Half"}
                </button>
              ))}
            </div>
          </div>
          <label className="block">
            <span className="label flex justify-between">
              Max impact per sale <span className="num text-text">{formatValue(maxImpactBps / 100, "pct")}</span>
            </span>
            <input type="range" min={25} max={500} step={25} value={maxImpactBps} onChange={(e) => setImpact(Number(e.target.value))} />
          </label>
          <label className="block">
            <span className="label flex justify-between">
              Max share of hourly volume <span className="num text-text">{formatValue(maxParticipationPct, "pct")}</span>
            </span>
            <input type="range" min={2} max={30} step={1} value={maxParticipationPct} onChange={(e) => setVolume(Number(e.target.value))} />
          </label>
        </div>
      </div>

      {preview && preview.rows.length > 0 ? (
        <div className={`overflow-x-auto border-t border-line transition-opacity ${busy === "preview" ? "opacity-60" : ""}`}>
          <table className="table min-w-[760px] num">
            <thead>
              <tr>
                <th>Order</th>
                <th>Token</th>
                <th>Why here</th>
                <th className="!text-right">Deadline</th>
                <th className="!text-right">Sales</th>
                <th className="!text-right">Covered</th>
                <th className="!text-right">Expected</th>
              </tr>
            </thead>
            <tbody>
              {preview.rows.map((r) => (
                <tr key={r.mint}>
                  <td className="text-faint">#{r.rank}</td>
                  <td>
                    <span className="flex items-center gap-2">
                      <TokenAvatar symbol={r.symbol} mint={r.mint} size={22} />
                      <span className="font-semibold">{r.symbol}</span>
                    </span>
                  </td>
                  <td>
                    {r.urgent ? (
                      <Badge tone="bad">
                        <AlertTriangle size={11} /> {r.reason}
                      </Badge>
                    ) : (
                      <span className="font-sans text-xs text-muted">{r.reason}</span>
                    )}
                  </td>
                  <td className="text-right">{r.deadlineHours} h</td>
                  <td className="text-right">{r.sales}</td>
                  <td className={`text-right ${r.coveragePct < 99 ? "text-warn" : ""}`}>{formatValue(r.coveragePct, "pct")}</td>
                  <td className="text-right">{formatValue(r.expectedProceedsUsd, "usd")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {preview?.skipped.length ? (
        <p className="border-t border-line px-4 py-2.5 text-xs text-muted sm:px-5">
          Left out: {preview.skipped.map((s) => `${s.symbol} (${s.reason})`).join(", ")}.
        </p>
      ) : null}
      {error ? <p className="border-t border-line px-4 py-2.5 text-sm text-bad sm:px-5">{error}</p> : null}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3 sm:px-5">
        <p className="text-xs text-muted">
          {preview && preview.rows.length > 0 ? (
            <>
              {plural(preview.totals.tokens, "token")}, {plural(preview.totals.sales, "sale")}, expected{" "}
              <span className="num text-text">{formatValue(preview.totals.expectedProceedsUsd, "usd")}</span> against{" "}
              <span className="num">{formatValue(preview.totals.markedUsd, "usd")}</span> marked. Urgent tokens get half the time. Each token sells only into its own pool.
            </>
          ) : mints.size === 0 ? (
            "Pick at least one token."
          ) : (
            "Planning…"
          )}
        </p>
        <div className="flex gap-2">
          <button className="btn btn-ghost" onClick={() => setOpen(false)}>
            Close
          </button>
          <button className="btn btn-primary" disabled={!preview?.rows.length || busy !== null} onClick={start}>
            {busy === "start" ? <Spinner size={15} /> : <Rocket size={15} />} Start {preview?.rows.length ?? 0} paper exits
          </button>
        </div>
      </div>
    </Panel>
  );
}
