"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { VersionedTransaction } from "@solana/web3.js";
import { ArrowLeft, CheckCircle2, ExternalLink, Recycle, ShieldCheck } from "lucide-react";
import { formatValue, LAMPORTS_PER_SOL } from "@steward/core";
import type { CleanupPreview } from "@steward/engine";
import { Panel } from "./desk";
import { Badge, Banner, Kpi, Spinner, shortAddr } from "./ui";
import { Val } from "./val";
import { WalletButton } from "./wallet-button";
import { CgCredit } from "./cg-credit";

type Prepared = { transaction: string; accounts: string[]; lamports: number; simulation: { ok: boolean; error: string | null; unitsConsumed: number | null } };
type Sent = { signature: string; status: string; error?: string };

const b64ToBytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const bytesToB64 = (bytes: Uint8Array) => {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
};
const sol = (lamports: number) => `${formatValue(lamports / LAMPORTS_PER_SOL, "tokens")} SOL`;

async function api<T>(url: string, body?: unknown): Promise<T> {
  const r = await fetch(url, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : undefined);
  const j = await r.json();
  if (!r.ok || j.error) throw new Error(j.error ?? `HTTP ${r.status}`);
  return j as T;
}

/**
 * The SOL locked in a wallet's empty token accounts, and one Phantom signature per twenty accounts
 * to take it back. Steward builds and simulates each transaction; the wallet signs it.
 */
export function CleanupView({ wallet }: { wallet: string }) {
  const w = useWallet();
  const [p, setP] = useState<CleanupPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [sent, setSent] = useState<Sent[]>([]);

  const load = useCallback(async () => {
    setError(null);
    try {
      setP(await api<CleanupPreview>(`/api/cleanup?wallet=${wallet}`));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [wallet]);
  useEffect(() => {
    void load();
  }, [load]);

  const connected = w.publicKey?.toBase58() ?? null;
  const mine = connected === wallet;

  async function reclaim() {
    if (!w.signTransaction || !mine) return;
    setError(null);
    setSent([]);
    try {
      setBusy("prepare");
      const { transactions } = await api<{ transactions: Prepared[] }>("/api/cleanup/prepare", { wallet });
      const bad = transactions.find((t) => !t.simulation.ok);
      if (bad) throw new Error(`The chain rejected a cleanup in simulation, so nothing was sent: ${bad.simulation.error}`);
      for (const [i, t] of transactions.entries()) {
        setBusy(`sign ${i + 1}/${transactions.length}`);
        const signed = await w.signTransaction(VersionedTransaction.deserialize(b64ToBytes(t.transaction)));
        setBusy(`send ${i + 1}/${transactions.length}`);
        const r = await api<Sent>("/api/cleanup/send", { wallet, signedTransaction: bytesToB64(signed.serialize()) });
        setSent((s) => [...s, r]);
        if (r.status === "failed") throw new Error(`Transaction ${i + 1} failed on chain: ${r.error}`);
      }
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Link href="/" className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-text">
          <ArrowLeft size={14} /> Check another wallet
        </Link>
        <div className="flex flex-wrap items-center gap-3 font-mono text-[0.68rem] uppercase tracking-[0.14em] text-faint">
          <span className="flex items-center gap-2 text-accent-text">
            <Recycle size={13} /> Wallet cleanup
          </span>
          <span>{shortAddr(wallet)}</span>
        </div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Take back the SOL in empty token accounts</h1>
        <p className="max-w-3xl text-sm text-muted">
          Every token account holds a SOL deposit for rent. When a token is sold to zero the account stays open and the deposit stays locked. Closing an empty account sends its deposit back to the wallet. Accounts that still hold tokens are left alone.
        </p>
      </div>

      {!p && !error ? (
        <div className="grid gap-4 sm:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="skeleton h-24" />
          ))}
        </div>
      ) : null}

      {p ? (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <Kpi label="SOL to take back" hint={`from ${p.close.length} empty ${p.close.length === 1 ? "account" : "accounts"}`}>
              <Val v={p.values.sol} /> SOL
            </Kpi>
            <Kpi label="In dollars" hint={p.values.solPrice ? <>at <Val v={p.values.solPrice} /> per SOL · <CgCredit /></> : "SOL price unavailable"}>
              {p.values.usd ? <Val v={p.values.usd} /> : "n/a"}
            </Kpi>
            <Kpi label="Signatures needed" hint={`${p.holding} accounts still hold tokens and stay open`}>
              {p.transactions}
            </Kpi>
          </div>

          <section className="card flex flex-wrap items-center gap-3 p-4">
            {p.close.length === 0 ? (
              <span className="flex items-center gap-2 text-sm text-good">
                <CheckCircle2 size={16} /> Nothing to close. This wallet has no empty token accounts it can close.
              </span>
            ) : !connected ? (
              <>
                <WalletButton />
                <span className="text-xs text-muted">Connect this wallet in Phantom to sign the cleanup.</span>
              </>
            ) : !mine ? (
              <Banner tone="warn">Phantom is connected to {shortAddr(connected)}. Switch to {shortAddr(wallet)} to close its accounts.</Banner>
            ) : (
              <>
                <button className="btn btn-primary" disabled={!!busy} onClick={reclaim}>
                  {busy ? <Spinner size={15} /> : <Recycle size={15} />} {busy ? busy.replace(/^sign/, "Sign in Phantom").replace(/^send/, "Sending").replace("prepare", "Building and simulating") : `Close ${p.close.length} ${p.close.length === 1 ? "account" : "accounts"}`}
                </button>
                <span className="flex items-center gap-1.5 text-xs text-muted">
                  <ShieldCheck size={13} /> Each transaction only closes accounts and sends their SOL to this wallet. Steward simulates it first and never holds your key.
                </span>
              </>
            )}
          </section>

          {error ? <Banner tone="bad">{error}</Banner> : null}
          {sent.length ? (
            <Banner tone={sent.every((s) => s.status !== "failed") ? "good" : "bad"} title="Sent">
              <ul className="space-y-1">
                {sent.map((s) => (
                  <li key={s.signature} className="font-mono text-xs">
                    <a className="inline-flex items-center gap-1 underline" href={`https://solscan.io/tx/${s.signature}`} target="_blank" rel="noreferrer">
                      {shortAddr(s.signature)} <ExternalLink size={11} />
                    </a>{" "}
                    {s.status}
                  </li>
                ))}
              </ul>
            </Banner>
          ) : null}

          {p.close.length ? (
            <Panel title="Empty accounts to close" icon={<Recycle size={13} />}>
              <div className="max-h-96 overflow-auto">
                <table className="table num">
                  <thead className="sticky top-0 bg-panel">
                    <tr>
                      <th>Account</th>
                      <th>Token</th>
                      <th>Program</th>
                      <th className="!text-right">Deposit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {p.close.map((a) => (
                      <tr key={a.address}>
                        <td>
                          <a className="underline decoration-dotted" href={`https://solscan.io/account/${a.address}`} target="_blank" rel="noreferrer">
                            {shortAddr(a.address)}
                          </a>
                        </td>
                        <td>
                          <a className="underline decoration-dotted" href={`https://solscan.io/token/${a.mint}`} target="_blank" rel="noreferrer">
                            {shortAddr(a.mint)}
                          </a>
                        </td>
                        <td>{a.programId.startsWith("TokenzQd") ? <Badge>Token-2022</Badge> : <Badge>Token</Badge>}</td>
                        <td className="text-right">{sol(a.lamports)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>
          ) : null}

          {p.skipped.length ? (
            <Panel title="Empty, but not closable from this wallet" icon={<ShieldCheck size={13} />}>
              <ul className="divide-y divide-line text-sm">
                {p.skipped.map((s) => (
                  <li key={s.address} className="flex flex-wrap justify-between gap-2 px-4 py-2.5">
                    <span className="font-mono text-xs">{shortAddr(s.address)}</span>
                    <span className="text-muted">{s.reason}</span>
                    <span className="num text-xs">{sol(s.lamports)}</span>
                  </li>
                ))}
              </ul>
            </Panel>
          ) : null}

          <p className="text-xs text-faint">
            Balances and deposits are read from chain with getTokenAccountsByOwner when the page loads; the dollar figure uses the Coingecko onchain SOL price. The close rules follow the token programs: the account must hold no tokens, and the
            wallet must be its owner with no other close authority. Token-2022 accounts with withheld transfer fees or confidential balances are listed, not closed.
          </p>
        </>
      ) : null}
      {error && !p ? <Banner tone="bad">{error}</Banner> : null}
    </div>
  );
}
