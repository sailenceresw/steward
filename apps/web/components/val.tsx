"use client";

import { formatValue, renderSegments, type Sourced } from "@steward/core";
import { useId } from "react";
import { CG_CREDIT } from "./cg-credit";

const PROVIDER: Record<string, string> = {
  coingecko: "Coingecko API",
  jupiter: "Jupiter Swap API",
  solana: "Solana RPC",
  steward: "Steward core (computed)",
};

function when(iso: string) {
  return iso.replace("T", " ").replace(/\.\d+Z$/, " UTC").replace(/Z$/, " UTC");
}

/** A figure on screen. Hover or focus shows where it came from. */
export function Val({ v, className = "", fallback = "n/a" }: { v: Sourced<unknown> | null | undefined; className?: string; fallback?: string }) {
  const tipId = useId();
  if (!v) return <span className={`text-muted ${className}`}>{fallback}</span>;
  const text = formatValue(v.value, v.unit);
  const s = v.source;
  const params = Object.entries(s.params)
    .filter(([k]) => k !== "inputs")
    .map(([k, val]) => `${k}=${val.length > 24 ? `${val.slice(0, 10)}…${val.slice(-6)}` : val}`)
    .join(" ");
  return (
    <span className={`group relative inline-block ${className}`}>
      <span
        tabIndex={0}
        aria-describedby={tipId}
        className="num cursor-help underline decoration-dotted decoration-1 underline-offset-[3px] decoration-[color-mix(in_srgb,var(--muted)_60%,transparent)] rounded-sm"
      >
        {text}
        {v.estimate ? <sup className="ml-0.5 text-[0.6rem] text-warn">est</sup> : null}
      </span>
      <span
        id={tipId}
        role="tooltip"
        className="pointer-events-none invisible absolute bottom-full left-1/2 z-50 mb-2 w-72 -translate-x-1/2 rounded-xl border border-line bg-panel p-3 text-left text-xs font-normal leading-relaxed text-text opacity-0 shadow-[var(--shadow-lg)] transition-opacity group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100"
      >
        <span className="block font-semibold">{v.label ?? "Value"}</span>
        <span className="block text-muted">{PROVIDER[s.provider] ?? s.provider}</span>
        {s.provider === "coingecko" ? <span className="block text-muted">{CG_CREDIT}</span> : null}
        <span className="mt-1 block break-all font-mono text-[0.7rem]">{s.endpoint}</span>
        {params ? <span className="block break-all font-mono text-[0.65rem] text-muted">{params}</span> : null}
        <span className="mt-1 block text-muted">Fetched {when(s.fetchedAt)}</span>
        {v.derivedFrom?.length ? (
          <span className="mt-1 block text-muted">
            From values <span className="font-mono">{v.derivedFrom.slice(0, 6).join(", ")}{v.derivedFrom.length > 6 ? "…" : ""}</span>
          </span>
        ) : null}
        {v.estimate ? <span className="mt-1 block text-warn">Estimate</span> : null}
        <span className="mt-1 block font-mono text-[0.65rem] text-muted">id {v.id}</span>
      </span>
    </span>
  );
}

/** Text written with {{v:id}} placeholders, rendered with each figure linked to its source. */
export function Grounded({ text, values }: { text: string; values: Sourced<unknown>[] }) {
  const segs = renderSegments(text, new Map(values.map((v) => [v.id, v])));
  return (
    <>
      {segs.map((s, i) => (s.kind === "value" ? <Val key={i} v={s.value} /> : <span key={i}>{s.text}</span>))}
    </>
  );
}
