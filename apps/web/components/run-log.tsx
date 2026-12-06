"use client";

import { useEffect } from "react";
import { describeTrigger, formatValue, type RunState } from "@steward/core";
import { ACTIONS, blockName } from "./labels";

type Row = { at: string; tag: string; cls: string; text: React.ReactNode; detail?: string };

/** Within one second a tick writes supervisor, then checks, then the fill. Newest first keeps that order reversed. */
const STEP: Record<string, number> = { PLAN: 0, WATCH: 0, TRIGGER: 0.5, SUPERVISOR: 1, CHECKS: 2, HELD: 2, PAUSE: 2, SKIP: 2, SIGN: 3, FILL: 4, DONE: 5 };

const time = (iso: string) => `${iso.slice(5, 10)} ${iso.slice(11, 19)}`;

/** Everything the run has done, in time order, newest at the top. Built from the run's events only. */
/** The run as a log, newest first. A row at `highlightAt` (to the second) is marked and scrolled to, so the Kitchen view can open it. */
export function RunLog({ s, highlightAt = null }: { s: RunState; highlightAt?: string | null }) {
  const hl = highlightAt ? highlightAt.slice(0, 19) : null;
  useEffect(() => {
    if (hl) document.querySelector("[data-log-hl=\"1\"]")?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [hl]);
  const rows: Row[] = [];
  if (s.createdAt) {
    rows.push({
      at: s.createdAt,
      tag: "PLAN",
      cls: "text-accent-text",
      text: s.mandate?.trigger ? <>Mandate confirmed and armed. Nothing sells until it starts {describeTrigger(s.mandate.trigger)}.</> : <>Mandate confirmed. {s.tranches.length} sales scheduled before the deadline.</>,
    });
  }
  if (s.lastWatch && !s.triggered) rows.push({ at: s.lastWatch.at, tag: "WATCH", cls: "text-warn", text: <>Trigger checked, not fired · {s.lastWatch.note}</> });
  if (s.triggered) {
    rows.push({ at: s.triggered.at, tag: "TRIGGER", cls: "text-good", text: <>Trigger fired · {s.triggered.reason}. {s.tranches.length} sales planned from this hour.</> });
  }
  for (const g of s.guardLog) {
    const n = g.trancheIndex + 1;
    if (g.result.pass) {
      const missing = g.trail.filter((x) => x.unavailable).length;
      rows.push({
        at: g.at,
        tag: "CHECKS",
        cls: "text-good",
        text: missing ? <>Sale #{n}: {g.trail.length - missing} checks passed, {missing} unavailable</> : <>Sale #{n}: all {g.trail.length} checks passed</>,
        detail: g.trail.map((x) => `${x.unavailable ? "unavailable " : ""}${blockName(x.guard)}: ${x.detail}`).join("\n"),
      });
    } else {
      const r = g.result;
      rows.push({
        at: g.at,
        tag: g.skipped ? "SKIP" : r.action === "pause" ? "PAUSE" : "HELD",
        cls: g.skipped ? "text-bad" : "text-warn",
        text: (
          <>
            Sale #{n} {g.skipped ? "skipped" : "held back"} by <span className="text-text">{blockName(r.guard)}</span>
            <span className="text-faint"> · {r.reason}</span>
          </>
        ),
        detail: g.trail.map((x) => `${x.unavailable ? "unavailable" : x.pass ? "pass" : "fail"} ${blockName(x.guard)}: ${x.detail}`).join("\n"),
      });
    }
  }
  for (const p of s.proposals) {
    const action = p.applied?.action ?? p.proposal.action;
    rows.push({
      at: p.at,
      tag: "SUPERVISOR",
      cls: "text-[var(--accent-2)]",
      text: (
        <>
          {ACTIONS[action] ?? action}
          {p.trancheIndex !== null ? <> on sale #{p.trancheIndex + 1}</> : null}
          <span className="text-faint"> · {p.by === "claude" ? "Claude, tighten-only check passed" : "rules"}</span>
        </>
      ),
    });
  }
  for (const f of s.fills) {
    rows.push({
      at: f.at,
      tag: "FILL",
      cls: "text-good",
      text: (
        <>
          Sale #{f.trancheIndex + 1}: sold {formatValue(f.tokensSold, "tokens")} for <span className="text-good">{formatValue(f.usdReceived, "usd")}</span>
          {f.benchmark ? (
            <span className="text-faint">
              {" "}
              · {f.benchmark.bps >= 0 ? "+" : ""}
              {formatValue(f.benchmark.bps, "bps")} vs market
            </span>
          ) : null}
          <span className="text-faint"> · {f.mode}</span>
        </>
      ),
    });
  }
  if (s.pendingSignature) {
    rows.push({ at: s.lastTickAt ?? s.createdAt ?? "", tag: "SIGN", cls: "text-warn", text: <>Sale #{s.pendingSignature.trancheIndex + 1} is waiting for your Phantom signature</> });
  }
  if (s.finished) rows.push({ at: s.finished.at, tag: "DONE", cls: "text-muted", text: <>Run finished · {s.finished.reason}</> });
  rows.sort((a, b) => b.at.slice(0, 19).localeCompare(a.at.slice(0, 19)) || (STEP[b.tag] ?? 0) - (STEP[a.tag] ?? 0) || b.at.localeCompare(a.at));

  if (rows.length === 0) return <p className="term px-5 py-6 text-muted">No events yet.</p>;
  return (
    <ul className="term">
      {rows.map((r, i) => (
        <li key={i} className={`term-row term-wide ${hl && r.at.slice(0, 19) === hl ? "bg-panel-2 ring-1 ring-accent" : ""}`} title={r.detail} data-log-hl={hl && r.at.slice(0, 19) === hl ? "1" : undefined}>
          <span className="text-faint">{r.at ? time(r.at) : ""}</span>
          <span className={`text-[0.66rem] font-semibold tracking-wider ${r.cls}`}>{r.tag}</span>
          <span className="min-w-0 text-muted">{r.text}</span>
        </li>
      ))}
    </ul>
  );
}
