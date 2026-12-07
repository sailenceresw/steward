"use client";

import { useWallet } from "@solana/wallet-adapter-react";
import { VersionedTransaction } from "@solana/web3.js";
import { useState } from "react";
import { KeyRound, ShieldOff } from "lucide-react";
import { allowanceStatus, TOKEN_2022_PROGRAM_ID, type AllowanceCluster, type RunState, type Sourced } from "@steward/core";
import { Badge, Banner, Spinner, utc } from "./ui";
import { Val } from "./val";
import { WalletButton } from "./wallet-button";

export type AllowancePanelInfo = { enabled: boolean; cluster: AllowanceCluster; error: string | null; executor: string | null; maxUsd: Sourced<number> };

const b64ToBytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const bytesToB64 = (bytes: Uint8Array) => {
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
};
const short = (k: string) => `${k.slice(0, 4)}…${k.slice(-4)}`;
const latest = (values: Sourced<unknown>[], label: string) => [...values].reverse().find((v) => v.label === label) ?? null;

type Post = (path: string, body: unknown, label: string) => Promise<any>;

/**
 * Scoped allowance, devnet preview. The wallet approves one exact allowance with the executor as
 * delegate, and can revoke it at any time. Only the wallet can revoke, so when the run stops the
 * panel asks for it.
 */
export function AllowancePanel({ s, info, canControl, busy, post, onError }: { s: RunState; info: AllowancePanelInfo; canControl: boolean; busy: string | null; post: Post; onError: (m: string) => void }) {
  const wallet = useWallet();
  const [mint, setMint] = useState("");
  const status = allowanceStatus(s, new Date().toISOString());
  const al = s.allowance;
  if (!info.enabled && !al) return null;
  if (status === "none" && (s.finished || s.mandate?.mode !== "paper")) return null;
  const cluster = al?.cluster ?? info.cluster;

  async function signAndSend(prepare: unknown, confirm: (signed: string) => unknown, label: string) {
    if (!wallet.publicKey || !wallet.signTransaction) return onError("Connect your wallet first.");
    if (wallet.publicKey.toBase58() !== s.wallet) return onError(`Connect the wallet this run sells from (${short(s.wallet)}).`);
    const prep = await post("/allowance", prepare, label);
    if (!prep?.transaction) return;
    try {
      const signed = await wallet.signTransaction(VersionedTransaction.deserialize(b64ToBytes(prep.transaction)));
      await post("/allowance", confirm(bytesToB64(signed.serialize())), label);
    } catch (e) {
      onError((e as Error).message);
    }
  }
  const approve = () =>
    signAndSend({ action: "prepare_approve", mint: mint || null }, (signedTransaction) => ({ action: "confirm_approve", signedTransaction, mint: mint || null }), "allowance");
  const revoke = () => signAndSend({ action: "prepare_revoke" }, (signedTransaction) => ({ action: "confirm_revoke", signedTransaction }), "revoke");

  const reason = al?.revokeNeeded?.reason ?? (s.finished ? `the run finished (${s.finished.reason})` : s.killSwitch ? "the kill switch is on" : "the deadline passed");
  const revokeButton = (
    <button className="btn btn-sm btn-danger" disabled={!!busy || !canControl} onClick={revoke}>
      {busy === "revoke" ? <Spinner size={13} /> : <ShieldOff size={13} />} Revoke
    </button>
  );

  return (
    <section className="card space-y-3 p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-2">
        <KeyRound size={16} className="text-muted" />
        <h2 className="font-semibold">Scoped allowance</h2>
        <Badge tone="warn">Preview</Badge>
        <Badge>{cluster}</Badge>
        {al ? <Badge>{al.programId === TOKEN_2022_PROGRAM_ID ? "Token-2022" : "SPL Token"}</Badge> : null}
      </div>

      {status === "revoke_needed" ? (
        <Banner tone="warn" title="Press Revoke to remove the allowance" action={canControl ? <span className="flex gap-2"><WalletButton />{revokeButton}</span> : null}>
          The executor stopped because {reason}. Only your wallet can remove the allowance, so it stays on chain until you revoke it.
        </Banner>
      ) : null}

      {status === "none" ? (
        <div className="space-y-3 text-sm text-muted">
          <p>
            Your wallet signs one approveChecked for the tokens left to sell, at the token&apos;s decimals, with the Steward executor{info.executor ? ` (${short(info.executor)})` : ""} as delegate. Before each sale the executor
            checks the delegated amount on chain and simulates its delegated transfer back to your own token account. Nothing is sent with the executor key on this preview: sales stay paper fills. The allowance
            is capped at <Val v={info.maxUsd} /> and you can revoke it at any time.
          </p>
          {info.error ? <p className="text-warn">{info.error}</p> : null}
          {cluster === "devnet" && canControl ? (
            <label className="block text-xs">
              Devnet test mint (optional, same decimals as the token; mainnet mints do not exist on devnet)
              <input className="input mt-1 w-full font-mono text-xs" value={mint} onChange={(e) => setMint(e.target.value)} placeholder="leave empty to use the run's token" />
            </label>
          ) : null}
          {canControl ? (
            <div className="flex flex-wrap gap-2">
              <WalletButton />
              <button className="btn btn-sm btn-primary" disabled={!!busy || !!info.error} onClick={approve}>
                {busy === "allowance" ? <Spinner size={13} /> : <KeyRound size={13} />} Approve allowance
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {al && status !== "none" ? (
        <div className="grid gap-3 text-sm sm:grid-cols-3">
          <div>
            <div className="text-xs text-muted">Approved</div>
            <Val v={latest(al.values, "Allowance amount (tokens left to sell)")} />
            <div className="text-xs text-muted">worth <Val v={latest(al.values, "Allowance value (higher of today's and the plan price)") ?? latest(al.values, "Allowance value at the plan price")} />, cap <Val v={latest(al.values, "Allowance cap (STEWARD_ALLOWANCE_MAX_USD)")} /></div>
          </div>
          <div>
            <div className="text-xs text-muted">Left</div>
            <Val v={latest(al.values, "Allowance left after this sale") ?? latest(al.values, "Allowance amount (tokens left to sell)")} />
            <div className="text-xs text-muted">on chain <Val v={latest(al.values, "Delegated amount on chain")} /></div>
          </div>
          <div className="text-xs text-muted">
            <div>Delegate {short(al.delegate)}</div>
            <div>Token account {short(al.tokenAccount)}</div>
            <div>{al.revoked ? `Revoked ${utc(al.revoked.at)}` : `Approved ${utc(al.approvedAt)}`}</div>
          </div>
          {status === "active" && canControl ? <div className="sm:col-span-3 flex gap-2"><WalletButton />{revokeButton}</div> : null}
        </div>
      ) : null}
    </section>
  );
}
