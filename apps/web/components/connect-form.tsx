"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, Check, ClipboardPaste, ShieldCheck, SlidersHorizontal, Sparkles } from "lucide-react";
import { Banner, ProgressBar, Spinner } from "./ui";
import { WalletConnectLazy } from "./wallet-connect-lazy";

/** A public wallet with a handful of long-tail tokens, for trying the app without your own. */
const SAMPLE_WALLET = "9nXDunV8eNvYSVys7JSBkm2hz9Q79Q3EYeko19srVeMC";
const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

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

type Phase = { label: string; state: "done" | "now" | "next" };

export function ConnectForm() {
  const router = useRouter();
  const [wallet, setWallet] = useState("");
  const [impactPct, setImpactPct] = useState(2);
  const [part, setPart] = useState(10);
  const [maxHoldings, setMaxHoldings] = useState(6);
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<string>("");
  const [done, setDone] = useState<{ n: number; of: number } | null>(null);
  const [stage, setStage] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const started = useRef(0);
  const [elapsed, setElapsed] = useState(0);

  // A connected wallet fills the address, unless the visitor already typed one.
  const onWalletAddress = useCallback((a: string) => setWallet((w) => w || a), []);

  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => setElapsed(Math.round((Date.now() - started.current) / 1000)), 1000);
    return () => clearInterval(t);
  }, [busy]);

  const valid = ADDRESS.test(wallet.trim());

  async function paste() {
    try {
      const t = (await navigator.clipboard.readText()).trim();
      if (t) setWallet(t);
    } catch {
      // Clipboard blocked: the user can paste by hand.
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!valid) return setError("That does not look like a Solana address.");
    setBusy(true);
    setError(null);
    setLast("Starting");
    setDone(null);
    setStage(0);
    started.current = Date.now();
    setElapsed(0);
    try {
      const res = await fetch("/api/report", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ wallet: wallet.trim(), maxImpactBps: Math.round(impactPct * 100), maxParticipationPct: part, maxHoldings }),
      });
      if (!res.ok || !res.body) throw new Error((await res.json()).error ?? `HTTP ${res.status}`);
      let scanId: string | null = null;
      await readNdjson(res, (o) => {
        if (o.progress) {
          const msg = String(o.progress);
          setLast(msg);
          if (/PnL/i.test(msg)) setStage((s) => Math.max(s, 1));
          if (/^Checking|^Finished/.test(msg)) setStage((s) => Math.max(s, 2));
          const m = msg.match(/Finished (\d+) of (\d+)/);
          if (m) setDone({ n: Number(m[1]), of: Number(m[2]) });
          if (msg === "Done") setStage(3);
        }
        if (o.error) setError(o.error);
        if (o.done) scanId = o.scanId;
      });
      if (scanId) {
        setStage(3);
        router.push(`/report/${scanId}`);
        return;
      }
      setBusy(false);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  const phases: Phase[] = ["Read balances", "Read profit and loss", "Check each token", "Build the report"].map((label, i) => ({
    label,
    state: i < stage ? "done" : i === stage ? "now" : "next",
  }));
  const pct = done ? (100 * done.n) / Math.max(done.of, 1) : stage >= 2 ? 5 : stage * 3;

  return (
    <form onSubmit={submit} className="card glow-ring relative overflow-hidden p-5 sm:p-6">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px" style={{ background: "linear-gradient(90deg, transparent, var(--accent), var(--accent-2), transparent)" }} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="eyebrow mb-1 text-accent-text">Order ticket</div>
          <h2 className="text-xl font-semibold tracking-tight">Price your bag</h2>
          <p className="text-sm text-muted">Drop in any Solana wallet. See the exit before you take it.</p>
        </div>
        <WalletConnectLazy onAddress={onWalletAddress} />
      </div>

      <div className="mt-5">
        <label htmlFor="wallet" className="label">
          Wallet address
        </label>
        <div className="relative">
          <input
            id="wallet"
            className="input pr-24 font-mono text-[0.85rem]"
            placeholder="Paste a Solana wallet address"
            value={wallet}
            onChange={(e) => setWallet(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            disabled={busy}
            aria-invalid={wallet.length > 0 && !valid}
          />
          <button type="button" onClick={paste} disabled={busy} className="btn btn-ghost btn-sm absolute right-1.5 top-1/2 -translate-y-1/2">
            <ClipboardPaste size={14} /> Paste
          </button>
        </div>
        <div className="mt-2 flex items-center justify-between gap-2 text-xs">
          {wallet.length > 0 && !valid ? (
            <span className="text-bad">Solana addresses are 32 to 44 letters and digits.</span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-faint">
              <ShieldCheck size={12} className="text-good" /> Read-only. No funds, no signature, no private key.
            </span>
          )}
          <button type="button" className="inline-flex shrink-0 items-center gap-1 font-medium text-accent-text hover:underline" onClick={() => setWallet(SAMPLE_WALLET)} disabled={busy}>
            <Sparkles size={12} /> Try a sample wallet
          </button>
        </div>
      </div>

      <details className="group mt-4 rounded-xl border border-line bg-panel-2 open:bg-panel">
        <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 px-3.5 py-2.5 text-sm text-muted hover:text-text">
          <span className="mr-1 font-medium">Exit limits</span>
          <span className="chip num border border-line bg-panel-2 text-[0.7rem] font-medium">impact up to {impactPct}%</span>
          <span className="chip num border border-line bg-panel-2 text-[0.7rem] font-medium">{part}% of volume</span>
          <span className="chip num border border-line bg-panel-2 text-[0.7rem] font-medium">{maxHoldings} tokens</span>
          <span className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-accent-text">
            <SlidersHorizontal size={13} /> <span className="group-open:hidden">Adjust</span>
            <span className="hidden group-open:inline">Done</span>
          </span>
        </summary>
        <div className="grid gap-4 px-3.5 pb-4 pt-1 sm:grid-cols-3">
          <label className="text-sm">
            <span className="label flex justify-between">
              Max price impact <b className="text-text num">{impactPct}%</b>
            </span>
            <input type="range" min={0.25} max={10} step={0.25} value={impactPct} onChange={(e) => setImpactPct(Number(e.target.value))} disabled={busy} />
            <span className="text-[0.7rem] text-faint">How much a sale may push the price down.</span>
          </label>
          <label className="text-sm">
            <span className="label flex justify-between">
              Share of hourly volume <b className="text-text num">{part}%</b>
            </span>
            <input type="range" min={1} max={50} step={1} value={part} onChange={(e) => setPart(Number(e.target.value))} disabled={busy} />
            <span className="text-[0.7rem] text-faint">The most of an hour's trading you take.</span>
          </label>
          <label className="text-sm">
            <span className="label flex justify-between">
              Tokens to check <b className="text-text num">{maxHoldings}</b>
            </span>
            <input type="range" min={1} max={12} step={1} value={maxHoldings} onChange={(e) => setMaxHoldings(Number(e.target.value))} disabled={busy} />
            <span className="text-[0.7rem] text-faint">Largest positions first. More takes longer.</span>
          </label>
        </div>
      </details>

      <button className="btn btn-primary btn-lg mt-5 w-full" disabled={busy || !wallet}>
        {busy ? (
          <>
            <Spinner /> Reading the pools · <span className="num">{elapsed}s</span>
          </>
        ) : (
          <>
            Show my real exit <ArrowRight size={16} />
          </>
        )}
      </button>

      {!busy ? <p className="mt-2.5 text-center text-[0.7rem] text-faint">One to two minutes. Quotes from Jupiter, market data by Coingecko.</p> : null}

      {busy ? (
        <div className="rise mt-4 space-y-3 rounded-xl border border-line bg-panel-2 p-4" aria-live="polite">
          <ProgressBar value={pct} />
          <ol className="grid gap-1.5 text-sm sm:grid-cols-2">
            {phases.map((p) => (
              <li key={p.label} className={`flex items-center gap-2 ${p.state === "next" ? "text-faint" : p.state === "now" ? "font-medium" : "text-muted"}`}>
                {p.state === "done" ? <Check size={14} className="text-good" /> : p.state === "now" ? <Spinner size={14} className="text-accent" /> : <span className="mx-[3px] h-2 w-2 rounded-full bg-line-strong" />}
                {p.label}
                {p.label === "Check each token" && done ? <span className="text-xs text-muted num">({done.n} of {done.of})</span> : null}
              </li>
            ))}
          </ol>
          <p className="truncate font-mono text-[0.72rem] text-faint">{last}</p>
          <p className="text-xs text-muted">Usually one to two minutes. Jupiter quotes are rate limited without a key, so each token takes a moment.</p>
        </div>
      ) : null}

      {error ? (
        <div className="mt-4">
          <Banner tone="bad" title="Could not build the report">
            {error}
          </Banner>
        </div>
      ) : null}
    </form>
  );
}
