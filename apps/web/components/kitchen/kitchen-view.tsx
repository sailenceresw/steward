"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { ExternalLink, Pause, Play, SkipBack, SkipForward } from "lucide-react";
import { GUARD_ORDER, KITCHEN_STATIONS, type KitchenStation, type KitchenStep } from "@steward/core";
import { SPEEDS, useKitchenPlayer } from "./use-kitchen-player";

const KitchenScene = dynamic(() => import("./kitchen-scene"), { ssr: false, loading: () => <div className="skeleton h-full w-full rounded-xl" /> });

/**
 * True when the browser can draw WebGL. Creating a context is slow on phones, so this runs only
 * when the 3D scene is about to load, and the test context is released straight after.
 */
function canWebGL(): boolean {
  try {
    const c = document.createElement("canvas");
    const gl = c.getContext("webgl2") ?? c.getContext("webgl");
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    return !!gl;
  } catch {
    return false;
  }
}

/** 2D for reduced motion or when asked; otherwise 3D, subject to the WebGL check at load time. */
function useMode(force2d?: boolean): "3d" | "2d" | null {
  const [mode, setMode] = useState<"3d" | "2d" | null>(null);
  useEffect(() => {
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const pick = () => setMode(force2d || reduced.matches ? "2d" : "3d");
    pick();
    reduced.addEventListener("change", pick);
    return () => reduced.removeEventListener("change", pick);
  }, [force2d]);
  return mode;
}

function useOnScreen<T extends Element>() {
  const ref = useRef<T>(null);
  // Starts off screen, so a scene below the fold does not load its 3D code until it is scrolled to.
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

const toneClass = (t: KitchenStep["tone"]) => (t === "good" ? "text-good" : t === "warn" ? "text-warn" : t === "bad" ? "text-bad" : "text-text");

/** The 2D version of the same flow: the stations in a row, the current one lit, the lamps below. */
function Flow2D({ step, onPick }: { step: KitchenStep | undefined; onPick: (s: KitchenStation) => void }) {
  return (
    <div className="rounded-xl border border-line bg-panel-2 p-3">
      <ol className="grid grid-cols-7 gap-1.5" aria-label="Stations">
        {KITCHEN_STATIONS.map((s, i) => {
          const active = step?.station === s.id;
          return (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => onPick(s.id)}
                aria-current={active ? "step" : undefined}
                className={`flex h-full w-full flex-col items-center gap-1 rounded-lg border px-1 py-2 text-center text-[0.68rem] leading-tight ${active ? "border-accent bg-panel text-text" : "border-line text-muted"}`}
              >
                <span className="font-mono text-[0.6rem] text-faint">{i + 1}</span>
                {s.name}
              </button>
            </li>
          );
        })}
      </ol>
      <div className="mt-2 flex items-center justify-center gap-1.5" aria-label="The eight checks">
        {GUARD_ORDER.map((g) => {
          const l = step?.station === "guards" ? step.lamps?.find((x) => x.guard === g) : undefined;
          const c = !l || l.state === "idle" ? "bg-panel-3" : l.state === "pass" ? "bg-good" : l.state === "unavailable" ? "bg-warn" : "bg-bad";
          return <span key={g} title={l ? `${l.label}: ${l.detail}` : g} className={`size-3 rounded-full ${c}`} />;
        })}
      </div>
    </div>
  );
}

/** Every step of the run in order, for the 2D version: nothing moves, and each step can be picked. */
function StepList({ steps, index, onSeek }: { steps: KitchenStep[]; index: number; onSeek: (i: number) => void }) {
  return (
    <ol className="max-h-72 space-y-1 overflow-auto rounded-xl border border-line bg-panel p-2" aria-label="The run, step by step">
      {steps.map((s, i) => {
        const station = KITCHEN_STATIONS.find((k) => k.id === s.station)?.name ?? s.station;
        return (
          <li key={`${s.eventId}-${i}`}>
            <button
              type="button"
              onClick={() => onSeek(i)}
              aria-current={i === index ? "step" : undefined}
              className={`grid w-full grid-cols-[1.6rem_7rem_1fr] items-baseline gap-2 rounded-lg px-2 py-1.5 text-left text-xs ${i === index ? "bg-panel-2 text-text" : "text-muted hover:bg-panel-2"}`}
            >
              <span className="font-mono text-faint">{i + 1}</span>
              <span className="font-semibold">{station}</span>
              <span className={toneClass(s.tone)}>{s.title}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * The run's event log played as a kitchen. Steps come from kitchenSteps() on the run's real events.
 * Picking a station jumps to the latest step there and calls onOpenLog with that step, so the
 * page can open the matching Desk log entry.
 */
export function KitchenView({
  steps,
  onOpenLog,
  autoplay = false,
  loop = false,
  controls = true,
  height = 300,
  force2d,
  load3d = "visible",
}: {
  steps: KitchenStep[];
  onOpenLog?: (step: KitchenStep) => void;
  autoplay?: boolean;
  loop?: boolean;
  controls?: boolean;
  height?: number;
  force2d?: boolean;
  /** When to load the 3D scene: once it is on screen, or only after the visitor first interacts with the page. The 2D flow plays until then. */
  load3d?: "visible" | "interaction";
}) {
  const wanted = useMode(force2d);
  const [noGL, setNoGL] = useState(false);
  const mode = noGL ? "2d" : wanted;
  const [box, onScreen] = useOnScreen<HTMLDivElement>();
  const reduced = wanted === "2d";
  const p = useKitchenPlayer(steps.length, { autoplay: autoplay && !reduced, loop, visible: onScreen });
  // The 3D scene loads the first time the view is on screen and stays loaded after that.
  const [seen, setSeen] = useState(false);
  const [touched, setTouched] = useState(load3d === "visible");
  useEffect(() => {
    if (touched) return;
    const on = () => setTouched(true);
    const events = ["pointerdown", "pointermove", "keydown", "touchstart", "wheel", "scroll"] as const;
    for (const e of events) window.addEventListener(e, on, { once: true, passive: true });
    return () => {
      for (const e of events) window.removeEventListener(e, on);
    };
  }, [touched]);
  useEffect(() => {
    if (!onScreen || !touched || seen || noGL || wanted !== "3d") return;
    if (canWebGL()) setSeen(true);
    else setNoGL(true);
  }, [onScreen, touched, seen, noGL, wanted]);
  const step = steps[p.index];

  const pick = (station: KitchenStation) => {
    const i = [...steps.keys()].filter((k) => k <= p.index && steps[k].station === station).pop() ?? steps.findIndex((s) => s.station === station);
    if (i < 0) return;
    p.pause();
    p.seek(i);
    onOpenLog?.(steps[i]);
  };

  if (steps.length === 0) return <p className="text-sm text-muted">This run has no events to play yet.</p>;

  return (
    <div ref={box} className="space-y-3">
      {mode === null ? <div className="skeleton w-full rounded-xl" style={{ height }} /> : mode === "3d" && !seen ? (
        <div style={{ minHeight: height }} className="flex flex-col justify-center">
          <Flow2D step={step} onPick={pick} />
        </div>
      ) : mode === "3d" ? <KitchenScene steps={steps} index={p.index} progress={p.progress} playing={p.playing} visible={onScreen} onPick={pick} height={height} /> : <Flow2D step={step} onPick={pick} />}
      {mode === "2d" ? <StepList steps={steps} index={p.index} onSeek={(i) => { p.pause(); p.seek(i); }} /> : null}

      <div className="rounded-xl border border-line bg-panel p-3" aria-live="polite">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className={`text-sm font-semibold ${toneClass(step?.tone ?? "neutral")}`}>{step?.title}</p>
          <span className="font-mono text-[0.68rem] text-faint">
            {step ? `${step.eventType} · ${step.at.slice(5, 16).replace("T", " ")} UTC` : ""}
          </span>
        </div>
        <ul className="mt-1 space-y-0.5 text-xs text-muted">
          {step?.lines.map((l, i) => (
            <li key={i}>{l}</li>
          ))}
          {step?.station === "guards"
            ? step.lamps
                ?.filter((l) => l.state === "fail")
                .map((l) => (
                  <li key={l.guard} className="text-bad">
                    {l.label}: {l.detail}
                  </li>
                ))
            : null}
        </ul>
        {step?.link ? (
          <a className="mt-1 inline-flex items-center gap-1 text-xs underline" href={step.link} target="_blank" rel="noreferrer">
            View on Solana Explorer <ExternalLink size={11} />
          </a>
        ) : null}
      </div>

      {controls ? (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn btn-sm" onClick={() => p.step(-1)} aria-label="Previous step" disabled={p.index === 0}>
            <SkipBack size={14} />
          </button>
          <button type="button" className="btn btn-sm btn-primary" onClick={p.playing ? p.pause : p.play} aria-label={p.playing ? "Pause" : "Play"}>
            {p.playing ? <Pause size={14} /> : <Play size={14} />} {p.playing ? "Pause" : "Play"}
          </button>
          <button type="button" className="btn btn-sm" onClick={() => p.step(1)} aria-label="Next step" disabled={p.index >= steps.length - 1}>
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
          <span className="font-mono text-xs text-muted">
            {p.index + 1} / {steps.length}
          </span>
          {onOpenLog && step ? (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => onOpenLog(step)}>
              Open in Desk log
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
