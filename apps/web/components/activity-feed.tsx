import Link from "next/link";
import { Activity } from "lucide-react";
import { formatValue } from "@steward/core";
import type { ActivityItem, ActivityKind } from "@steward/engine";
import { LedDot, Panel } from "./desk";
import { ACTIONS, ago, blockName, CONTROLS } from "./labels";
import { shortAddr } from "./ui";

const TAG: Record<ActivityKind, { label: string; cls: string }> = {
  report: { label: "REPORT", cls: "text-accent-text" },
  run: { label: "RUN", cls: "text-accent-text" },
  fill: { label: "FILL", cls: "text-good" },
  held: { label: "HELD", cls: "text-warn" },
  supervisor: { label: "SUPERVISOR", cls: "text-[var(--accent-2)]" },
  control: { label: "CONTROL", cls: "text-bad" },
  finished: { label: "DONE", cls: "text-muted" },
};

function line(i: ActivityItem) {
  const who = i.symbol ?? `run ${i.runId.slice(0, 6)}`;
  const t = i.trancheIndex !== null ? ` #${i.trancheIndex + 1}` : "";
  switch (i.kind) {
    case "report":
      return <>Exit report built for {i.wallet ? <span className="text-text">{shortAddr(i.wallet)}</span> : "a wallet"}</>;
    case "run":
      return <>New {<span className="text-text">{who}</span>} exit planned</>;
    case "fill":
      return (
        <>
          <span className="text-text">{who}</span> sale{t} filled{i.usd !== null ? <> for <span className="text-good">{formatValue(i.usd, "usd")}</span></> : null}
          {i.mode ? <span className="text-faint"> · {i.mode}</span> : null}
        </>
      );
    case "held":
      return (
        <>
          <span className="text-text">{who}</span> sale{t} {i.skipped ? "skipped" : "held back"} by <span className="text-warn">{blockName(i.code ?? "check")}</span>
        </>
      );
    case "supervisor":
      return (
        <>
          Supervisor: <span className="text-text">{ACTIONS[i.code ?? ""] ?? i.code ?? "decision"}</span> on <span className="text-text">{who}</span>
          <span className="text-faint"> · {i.by === "claude" ? "Claude, checked" : "rules"}</span>
        </>
      );
    case "control":
      return (
        <>
          <span className="text-text">{who}</span>: {CONTROLS[i.code ?? ""] ?? i.code}
        </>
      );
    case "finished":
      return (
        <>
          <span className="text-text">{who}</span> run finished<span className="text-faint"> · {i.code ?? "done"}</span>
        </>
      );
  }
}

/** Terminal-style feed of what the desk has been doing, newest first. */
export function ActivityFeed({ items, className = "" }: { items: ActivityItem[]; className?: string }) {
  const now = Date.now();
  return (
    <Panel
      className={className}
      title="Desk activity"
      icon={<Activity size={13} />}
      right={
        <span className="flex items-center gap-2 font-mono text-[0.65rem] uppercase tracking-wider text-faint">
          <LedDot tone="good" pulse /> event log
        </span>
      }
    >
      {items.length === 0 ? (
        <p className="term px-4 py-6 text-muted">Nothing yet. Build an exit report to put the first line here.</p>
      ) : (
        <ul className="term">
          {items.map((i, n) => (
            <li key={`${i.runId}-${i.at}-${n}`}>
              <Link href={i.kind === "report" ? `/report/${i.runId}` : `/run/${i.runId}`} className="term-row hover:bg-panel-2">
                <span className="text-faint" title={i.at}>
                  {ago(i.at, now)}
                </span>
                <span className={`text-[0.66rem] font-semibold tracking-wider ${TAG[i.kind].cls}`}>{TAG[i.kind].label}</span>
                <span className="min-w-0 truncate text-muted">{line(i)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
