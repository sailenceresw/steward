"use client";

import { useWallet } from "@solana/wallet-adapter-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { WalletButton } from "./wallet-button";

/** Streams NDJSON lines from a fetch response. */
export async function readNdjson(res: Response, onLine: (o: any) => void) {
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (line) onLine(JSON.parse(line));
    }
  }
}

export function ConnectForm() {
  const { publicKey } = useWallet();
  const router = useRouter();
  const [wallet, setWallet] = useState("");
  const [impact, setImpact] = useState(200);
  const [part, setPart] = useState(10);
  const [maxHoldings, setMaxHoldings] = useState(6);
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const started = useRef(0);
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    if (publicKey && !wallet) setWallet(publicKey.toBase58());
  }, [publicKey, wallet]);

  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => setElapsed(Math.round((Date.now() - started.current) / 1000)), 1000);
    return () => clearInterval(t);
  }, [busy]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setLog([]);
    started.current = Date.now();
    try {
      const res = await fetch("/api/report", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ wallet: wallet.trim(), maxImpactBps: impact, maxParticipationPct: part, maxHoldings }),
      });
      if (!res.ok || !res.body) throw new Error((await res.json()).error ?? `HTTP ${res.status}`);
      let scanId: string | null = null;
      await readNdjson(res, (o) => {
        if (o.progress) setLog((l) => [...l.slice(-40), o.progress]);
        if (o.error) setError(o.error);
        if (o.done) scanId = o.scanId;
      });
      if (scanId) router.push(`/report/${scanId}`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="card space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Check a wallet</h2>
        <WalletButton />
      </div>
      <p className="text-sm text-muted">
        Connect Phantom or paste any public Solana address. Paper mode works with any address and needs no funds.
      </p>
      <input className="input font-mono" placeholder="Wallet address" value={wallet} onChange={(e) => setWallet(e.target.value)} required />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <label className="text-sm">
          <span className="text-muted">Impact limit (bps)</span>
          <input className="input mt-1" type="number" min={5} max={2000} value={impact} onChange={(e) => setImpact(Number(e.target.value))} />
        </label>
        <label className="text-sm">
          <span className="text-muted">Max share of hourly volume (%)</span>
          <input className="input mt-1" type="number" min={1} max={50} value={part} onChange={(e) => setPart(Number(e.target.value))} />
        </label>
        <label className="text-sm">
          <span className="text-muted">Holdings to check</span>
          <input className="input mt-1" type="number" min={1} max={12} value={maxHoldings} onChange={(e) => setMaxHoldings(Number(e.target.value))} />
        </label>
      </div>
      <div className="flex items-center gap-3">
        <button className="btn btn-primary" disabled={busy || !wallet}>
          {busy ? "Building exit report…" : "Build exit report"}
        </button>
        {busy ? <span className="text-sm text-muted num">{elapsed}s</span> : null}
      </div>
      {busy || log.length ? (
        <div className="rounded-lg bg-panel-2 p-3 font-mono text-xs text-muted">
          {log.slice(-6).map((l, i) => (
            <div key={i}>{l}</div>
          ))}
          {busy ? <div className="mt-1">Jupiter's keyless limit is about one quote every three seconds, so each holding takes a little while.</div> : null}
        </div>
      ) : null}
      {error ? <div className="rounded-lg bg-bad-soft p-3 text-sm text-bad">{error}</div> : null}
    </form>
  );
}
