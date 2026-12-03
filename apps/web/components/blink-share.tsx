"use client";

import { BellRing, Check, Copy, ExternalLink, Zap } from "lucide-react";
import { useEffect, useState } from "react";

/** Share a run as a Solana Action: a card that shows progress and, on live runs, lets the wallet sign the next sale anywhere Blinks render. */
export function BlinkShare({ runId, live, alertsLink = null }: { runId: string; live: boolean; alertsLink?: string | null }) {
  const [origin, setOrigin] = useState("");
  const [copied, setCopied] = useState(false);
  useEffect(() => setOrigin(window.location.origin), []);
  const action = origin ? `solana-action:${origin}/api/actions/run/${runId}` : "";
  const dial = action ? `https://dial.to/?action=${encodeURIComponent(action)}` : "#";

  async function copy() {
    try {
      await navigator.clipboard.writeText(`${origin}/run/${runId}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard can be blocked; the link is visible to copy by hand.
    }
  }

  return (
    <section className="card flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:p-5">
      {origin ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={`/api/actions/run/${runId}/icon`} alt="Blink card for this run" width={88} height={88} className="h-[88px] w-[88px] shrink-0 rounded-lg border border-line" />
      ) : (
        <div className="skeleton h-[88px] w-[88px] shrink-0" />
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <Zap size={15} className="text-warn" />
          <h2 className="font-semibold">Share as a Blink</h2>
        </div>
        <p className="mt-1 text-sm text-muted">
          {live
            ? "Sign the next sale from X, Telegram or any wallet that shows Blinks. Only this run's wallet can sign, and Steward checks the chain before it builds another sale."
            : "A live card of this run's progress that renders anywhere Blinks do. On live runs the same card carries the sign button."}
        </p>
        <code className="mt-2 block truncate rounded-md border border-line bg-panel-2 px-2.5 py-1.5 font-mono text-[0.72rem] text-muted">{action || "…"}</code>
      </div>
      <div className="flex shrink-0 flex-wrap gap-2">
        {alertsLink ? (
          <a className="btn btn-sm btn-primary" href={alertsLink} target="_blank" rel="noreferrer" title="Fills, held-back sales, signature requests and the finish, in Telegram">
            <BellRing size={13} /> Telegram alerts
          </a>
        ) : null}
        <button className="btn btn-sm" onClick={copy} disabled={!origin}>
          {copied ? <Check size={13} /> : <Copy size={13} />} {copied ? "Copied" : "Copy link"}
        </button>
        <a className="btn btn-sm" href={dial} target="_blank" rel="noreferrer">
          <ExternalLink size={13} /> Open in dial.to
        </a>
      </div>
    </section>
  );
}
