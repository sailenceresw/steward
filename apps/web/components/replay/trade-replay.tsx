"use client";

import { useEffect, useRef, useState } from "react";
import { CalendarClock, ExternalLink, FileCheck2, Gauge, Pause, PenLine, Play, ReceiptText, RotateCcw, ShieldCheck, SkipBack, SkipForward, Zap, type LucideIcon } from "lucide-react";
import { GUARD_ORDER, REPLAY_STAGES, type ReplayStage, type ReplayStep } from "@steward/core";
import { SPEEDS, useReplayPlayer } from "./use-replay-player";

const ICONS: Record<ReplayStage, LucideIcon> = { rule: PenLine, mandate: FileCheck2, plan: CalendarClock, checks: ShieldCheck, fill: Zap, score: Gauge, receipt: ReceiptText };

const toneText = (t: ReplayStep["tone"]) => (t === "good" ? "text-good" : t === "warn" ? "text-warn" : t === "bad" ? "text-bad" : "text-text");
const toneRing = (t: ReplayStep["tone"]) => (t === "good" ? "border-good/70 shadow-[0_0_0_3px_rgb(52_211_153/0.15)]" : t === "warn" ? "border-warn/70 shadow-[0_0_0_3px_rgb(251_191_36/0.15)]" : t === "bad" ? "border-bad/70 shadow-[0_0_0_3px_rgb(251_113_133/0.15)]" : "border-accent shadow-[0_0_0_3px_rgb(56_189_248/0.15)]");
const toneIcon = (t: ReplayStep["tone"]) => (t === "good" ? "bg-good/15 text-good" : t === "warn" ? "bg-warn/15 text-warn" : t === "bad" ? "bg-bad/15 text-bad" : "bg-accent/15 text-accent");

function useOnScreen<T extends Element>() {
  const ref = useRef<T>(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return setOn(true);
    if (!ref.current) return;
    const io = new IntersectionObserver(([e]) => setOn(e.isIntersecting), { threshold: 0.05 });
    io.observe(ref.current);
    return () => io.disconnect();
  }, []);
  return [ref, on] as const;
}

function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = matchMedia("(prefers-reduced-motion: reduce)");
    const on = () => setReduced(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return reduced;
}

/** The eight check lights for a step: green passed, red stopped the sale, amber could not run, dark not reached. */
function Lamps({ step, size = "size-1 sm:size-1.5" }: { step: ReplayStep | undefined; size?: string }) {
  return (
    <span className="flex items-center gap-[2px] sm:gap-[3px]" aria-hidden>
      {GUARD_ORDER.map((g) => {
        const l = step?.stage === "checks" ? step.lamps?.find((x) => x.guard === g) : undefined;
        const c = !l || l.state === "idle" ? "bg-panel-3" : l.state === "pass" ? "bg-good" : l.state === "unavailable" ? "bg-warn" : "bg-bad";
        return <span key={g} className={`${size} rounded-full ${c}`} />;
      })}
    </span>
  );
}

/**
 * A run's event log played as the stages of an exit: rule, mandate, plan, eight checks, fill, score
 * and receipt. Steps come from replaySteps() on the run's real events; every figure is read from
 * them. Each stage is a button that jumps to its latest step and, on the run page, opens the
 * matching Desk log entry.
 */
export function TradeReplay({
  steps,
  onOpenLog,
  autoplay = false,
  loop = false,
  controls = "full",
}: {
  steps: ReplayStep[];
  onOpenLog?: (step: ReplayStep) => void;
  autoplay?: boolean;
  loop?: boolean;
  /** "full" adds step, speed and scrubber controls and the list of every step; "compact" keeps play and the stages. */
  controls?: "full" | "compact";
}) {
  const reduced = useReducedMotion();
  const [box, onScreen] = useOnScreen<HTMLDivElement>();
  const p = useReplayPlayer(steps.length, { autoplay: autoplay && !reduced, loop, visible: onScreen });
  const step = steps[p.index];
  const stageIndex = REPLAY_STAGES.findIndex((s) => s.id === step?.stage);
  const visited = new Set(steps.slice(0, p.index + 1).map((s) => s.stage));
  const atEnd = p.index >= steps.length - 1;

  const pick = (stage: ReplayStage) => {
    const i = [...steps.keys()].filter((k) => k <= p.index && steps[k].stage === stage).pop() ?? steps.findIndex((s) => s.stage === stage);
    if (i < 0) return;
    p.pause();
    p.seek(i);
    onOpenLog?.(steps[i]);
  };
  const playPause = () => {
    if (p.playing) return p.pause();
    if (atEnd) p.seek(0);
    p.play();
  };

  if (steps.length === 0) return <p className="text-sm text-muted">This run has no events to play yet.</p>;

  return (
    <div ref={box} className="space-y-3">
      <div className="flex items-center gap-3">
        <button type="button" onClick={playPause} className="btn btn-primary btn-sm min-w-[6.5rem] justify-center" aria-label={p.playing ? "Pause the replay" : atEnd ? "Replay from the start" : "Play the replay"}>
          {p.playing ? <Pause size={14} /> : atEnd ? <RotateCcw size={14} /> : <Play size={14} />}
          {p.playing ? "Pause" : atEnd ? "Replay" : "Play"}
        </button>
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-panel-3" aria-hidden>
          <div className="h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: `${((p.index + 1) / steps.length) * 100}%` }} />
        </div>
        <span className="num font-mono text-xs text-muted">
          {p.index + 1}/{steps.length}
        </span>
      </div>

      <ol className="grid grid-cols-7 gap-1 sm:gap-2" aria-label="Stages of the exit">
        {REPLAY_STAGES.map((s, i) => {
          const Icon = ICONS[s.id];
          const active = step?.stage === s.id;
          const seen = visited.has(s.id);
          const present = steps.some((x) => x.stage === s.id);
          return (
            <li key={s.id} className="relative">
              {i > 0 ? <span aria-hidden className={`absolute -left-1 top-[1.6rem] hidden h-px w-1 sm:-left-2 sm:block sm:w-2 ${seen ? "bg-accent/60" : "bg-line"}`} /> : null}
              <button
                type="button"
                onClick={() => pick(s.id)}
                disabled={!present}
                aria-current={active ? "step" : undefined}
                title={s.does}
                className={`flex w-full flex-col items-center gap-1.5 rounded-xl border px-0.5 py-2.5 text-center transition-all duration-300 disabled:cursor-not-allowed disabled:opacity-40 sm:py-3 ${
                  active ? `${toneRing(step.tone)} bg-panel-2 -translate-y-0.5` : seen ? "border-line bg-panel-2 hover:border-accent/50" : "border-line bg-panel hover:border-accent/50"
                }`}
              >
                <span className={`grid size-8 place-items-center rounded-lg transition-colors sm:size-9 ${active ? toneIcon(step.tone) : seen ? "bg-panel-3 text-text" : "bg-panel-3 text-faint"}`}>
                  <Icon size={16} />
                </span>
                <span className={`text-[0.6rem] font-semibold leading-tight sm:text-xs ${active || seen ? "text-text" : "text-muted"}`}>{s.name}</span>
                {s.id === "checks" ? <Lamps step={active ? step : undefined} /> : null}
              </button>
            </li>
          );
        })}
      </ol>

      <div className="rounded-xl border border-line bg-panel p-3 sm:p-4" aria-live="polite">
        <div className="flex flex-wrap items-center gap-2">
          {stageIndex >= 0 ? (
            <span className="chip border border-line bg-panel-2 font-mono text-[0.65rem] uppercase tracking-wider text-muted">
              {stageIndex + 1} · {REPLAY_STAGES[stageIndex].name}
            </span>
          ) : null}
          <span className="ml-auto font-mono text-[0.65rem] text-faint">{step ? `${step.eventType} · ${step.at.slice(5, 16).replace("T", " ")} UTC` : ""}</span>
        </div>
        <p className={`mt-2 text-[0.95rem] font-semibold ${toneText(step?.tone ?? "neutral")}`}>{step?.title}</p>
        <ul className="mt-1 space-y-0.5 text-xs text-muted">
          {step?.lines.map((l, i) => (
            <li key={i}>{l}</li>
          ))}
          {step?.stage === "checks"
            ? step.lamps
                ?.filter((l) => l.state === "fail" || l.state === "unavailable")
                .map((l) => (
                  <li key={l.guard} className={l.state === "fail" ? "text-bad" : "text-warn"}>
                    {l.label}: {l.detail}
                  </li>
                ))
            : null}
        </ul>
        {step?.link ? (
          <a className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-accent-text hover:underline" href={step.link} target="_blank" rel="noreferrer">
            View on Solana Explorer <ExternalLink size={11} />
          </a>
        ) : null}
      </div>

      {controls === "full" ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn btn-sm" onClick={() => p.step(-1)} aria-label="Previous step" disabled={p.index === 0}>
              <SkipBack size={14} />
            </button>
            <button type="button" className="btn btn-sm" onClick={() => p.step(1)} aria-label="Next step" disabled={atEnd}>
              <SkipForward size={14} />
            </button>
            <div className="flex gap-1" role="radiogroup" aria-label="Speed">
              {SPEEDS.map((s) => (
                <button key={s} type="button" role="radio" aria-checked={p.speed === s} className="chip-btn" data-active={p.speed === s} onClick={() => p.setSpeed(s)}>
                  {s}x
                </button>
              ))}
            </div>
            <input
              type="range"
              min={0}
              max={steps.length - 1}
              step={1}
              value={p.index}
              onChange={(e) => {
                p.pause();
                p.seek(Number(e.target.value));
              }}
              aria-label="Step through the run"
              className="min-w-[8rem] flex-1"
            />
            {onOpenLog && step ? (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => onOpenLog(step)}>
                Open in Desk log
              </button>
            ) : null}
          </div>
          <details className="group rounded-xl border border-line bg-panel">
            <summary className="cursor-pointer list-none px-3 py-2 text-xs font-medium text-muted hover:text-text">All {steps.length} steps</summary>
            <ol className="max-h-72 space-y-0.5 overflow-auto px-2 pb-2" aria-label="The run, step by step">
              {steps.map((s, i) => (
                <li key={`${s.eventId}-${i}`}>
                  <button
                    type="button"
                    onClick={() => {
                      p.pause();
                      p.seek(i);
                    }}
                    aria-current={i === p.index ? "step" : undefined}
                    className={`grid w-full grid-cols-[1.6rem_5rem_1fr] items-baseline gap-2 rounded-lg px-2 py-1.5 text-left text-xs ${i === p.index ? "bg-panel-2 text-text" : "text-muted hover:bg-panel-2"}`}
                  >
                    <span className="font-mono text-faint">{i + 1}</span>
                    <span className="font-semibold">{REPLAY_STAGES.find((k) => k.id === s.stage)?.name}</span>
                    <span className={toneText(s.tone)}>{s.title}</span>
                  </button>
                </li>
              ))}
            </ol>
          </details>
        </>
      ) : null}
    </div>
  );
}
