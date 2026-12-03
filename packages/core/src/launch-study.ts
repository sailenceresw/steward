import type { Candle } from "./types";

/**
 * How long a new token kept a clean exit open. A position has a clean exit in an hour when the
 * trailing `windowHours` of pool volume, at your share of volume, could absorb the whole
 * position. The window closes at the last hour it was open, if it never opens again.
 */
export type ExitWindow = {
  firstTs: number;
  lastTs: number;
  peakTs: number;
  hoursToPeak: number;
  /** Hours from the first candle until the window last closed. Null while it is still open. */
  hoursOpen: number | null;
  /** True when the window was never open at all: no hour had enough volume. */
  neverOpen: boolean;
  stillOpen: boolean;
  /** Last close against the highest high, in percent (negative is a fall). */
  drawdownPct: number;
};

export type ExitWindowParams = { positionUsd: number; participationPct: number; windowHours: number };

export const LAUNCH_STUDY_DEFAULTS: ExitWindowParams = { positionUsd: 1_000, participationPct: 10, windowHours: 24 };

/** Candles are [ts seconds, open, high, low, close, volume USD], one per hour, oldest first. */
export function exitWindow(candles: Candle[], p: ExitWindowParams = LAUNCH_STUDY_DEFAULTS): ExitWindow | null {
  const cs = [...candles].filter((c) => Number.isFinite(c[0])).sort((a, b) => a[0] - b[0]);
  if (cs.length === 0) return null;
  const share = p.participationPct / 100;
  let trailing = 0;
  let lastOpen = -1;
  let peak = 0;
  for (let i = 0; i < cs.length; i++) {
    trailing += cs[i][5] || 0;
    if (i >= p.windowHours) trailing -= cs[i - p.windowHours][5] || 0;
    if (trailing * share >= p.positionUsd) lastOpen = i;
    if (cs[i][2] > cs[peak][2]) peak = i;
  }
  const firstTs = cs[0][0];
  const lastTs = cs[cs.length - 1][0];
  const stillOpen = lastOpen === cs.length - 1;
  const hours = (ts: number) => (ts - firstTs) / 3600;
  const high = cs[peak][2];
  return {
    firstTs,
    lastTs,
    peakTs: cs[peak][0],
    hoursToPeak: hours(cs[peak][0]),
    hoursOpen: stillOpen ? null : lastOpen < 0 ? 0 : hours(cs[lastOpen][0]) + 1,
    neverOpen: lastOpen < 0,
    stillOpen,
    drawdownPct: high > 0 ? 100 * (cs[cs.length - 1][4] / high - 1) : 0,
  };
}

export type LaunchStudySummary = {
  tokens: number;
  neverOpen: number;
  closedWithin: { h24: number; h72: number; d7: number };
  stillOpen: number;
  /** Median hours the window stayed open, over tokens whose window has closed (including never open as 0). */
  medianHoursOpen: number | null;
  medianDrawdownPct: number | null;
};

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function summarizeLaunchStudy(rows: ExitWindow[]): LaunchStudySummary {
  const closed = rows.filter((r) => !r.stillOpen).map((r) => r.hoursOpen ?? 0);
  return {
    tokens: rows.length,
    neverOpen: rows.filter((r) => r.neverOpen).length,
    closedWithin: {
      h24: closed.filter((h) => h <= 24).length,
      h72: closed.filter((h) => h <= 72).length,
      d7: closed.filter((h) => h <= 168).length,
    },
    stillOpen: rows.filter((r) => r.stillOpen).length,
    medianHoursOpen: median(closed),
    medianDrawdownPct: median(rows.map((r) => r.drawdownPct)),
  };
}
