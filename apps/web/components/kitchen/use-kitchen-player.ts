"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

/** Seconds each step stays on screen at 1x. */
export const STEP_SECONDS = 2.2;
export const SPEEDS = [1, 2, 4] as const;

export type KitchenPlayer = {
  /** Index of the step on screen. */
  index: number;
  /**
   * How far through the current step the playhead is (0 to 1). A ref, not state: it changes every
   * frame, and only the 3D scene reads it, inside its own frame loop.
   */
  progress: RefObject<number>;
  playing: boolean;
  speed: (typeof SPEEDS)[number];
  play: () => void;
  pause: () => void;
  toggle: () => void;
  step: (by: 1 | -1) => void;
  seek: (index: number) => void;
  setSpeed: (s: (typeof SPEEDS)[number]) => void;
};

/**
 * Plays a list of steps on a clock. Stops at the last step unless `loop` is set. Pauses while the
 * tab is hidden or `visible` is false, so an off-screen scene costs nothing.
 */
export function useKitchenPlayer(count: number, opts: { autoplay?: boolean; loop?: boolean; visible?: boolean } = {}): KitchenPlayer {
  const [index, setIndex] = useState(0);
  const progress = useRef(0);
  const [playing, setPlaying] = useState(!!opts.autoplay);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  const [hidden, setHidden] = useState(false);
  const raf = useRef<number | null>(null);
  const last = useRef<number | null>(null);
  const state = useRef({ index: 0, progress: 0 });

  // Autoplay can turn off after mount, once the view learns the visitor prefers reduced motion.
  const mounted = useRef(false);
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    setPlaying(!!opts.autoplay);
  }, [opts.autoplay]);

  useEffect(() => {
    const on = () => setHidden(document.visibilityState === "hidden");
    on();
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, []);

  const running = playing && !hidden && opts.visible !== false && count > 0;

  useEffect(() => {
    if (!running) {
      last.current = null;
      return;
    }
    const tick = (t: number) => {
      const dt = last.current === null ? 0 : (t - last.current) / 1000;
      last.current = t;
      let { index: i, progress: p } = state.current;
      p += (dt * speed) / STEP_SECONDS;
      while (p >= 1) {
        if (i < count - 1) {
          i += 1;
          p -= 1;
        } else if (opts.loop) {
          i = 0;
          p -= 1;
        } else {
          p = 1;
          setPlaying(false);
          break;
        }
      }
      // Re-render only when the step changes, not on every frame.
      if (i !== state.current.index) setIndex(i);
      state.current = { index: i, progress: p };
      progress.current = p;
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => {
      if (raf.current !== null) cancelAnimationFrame(raf.current);
    };
  }, [running, speed, count, opts.loop]);

  const seek = useCallback(
    (i: number) => {
      const c = Math.max(0, Math.min(count - 1, Math.round(i)));
      state.current = { index: c, progress: 0 };
      progress.current = 0;
      setIndex(c);
    },
    [count],
  );

  return {
    index,
    progress,
    playing,
    speed,
    play: () => {
      if (state.current.index >= count - 1 && state.current.progress >= 1) seek(0);
      setPlaying(true);
    },
    pause: () => setPlaying(false),
    toggle: () => setPlaying((p) => !p),
    step: (by) => {
      setPlaying(false);
      seek(state.current.index + by);
    },
    seek,
    setSpeed,
  };
}
