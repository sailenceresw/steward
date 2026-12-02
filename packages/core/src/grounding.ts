import { formatValue } from "./format";
import type { Sourced } from "./types";

export const PLACEHOLDER = /\{\{v:([a-z0-9]+)\}\}/g;

export type GroundingResult = { ok: true } | { ok: false; errors: string[] };

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Numbers by reference. Text written by a model may contain digits only through
 * {{v:<id>}} placeholders whose ids exist in the evidence set. Token symbols that
 * contain digits can be allow-listed.
 */
export function checkGrounding(text: string, knownIds: Set<string>, allowWords: string[] = []): GroundingResult {
  const errors: string[] = [];
  for (const m of text.matchAll(PLACEHOLDER)) {
    if (!knownIds.has(m[1])) errors.push(`unknown value id ${m[1]}`);
  }
  let rest = text.replace(PLACEHOLDER, " ");
  for (const w of allowWords.filter((w) => /\d/.test(w))) {
    rest = rest.replace(new RegExp(`(?<![A-Za-z0-9])${escapeRe(w)}(?![A-Za-z0-9])`, "gi"), " ");
  }
  const digit = rest.match(/[^\s]*\d[^\s]*/);
  if (digit) errors.push(`typed a number outside a placeholder: "${digit[0]}"`);
  if (/\{\{|\}\}/.test(rest)) errors.push("malformed placeholder");
  return errors.length ? { ok: false, errors } : { ok: true };
}

export type Segment = { kind: "text"; text: string } | { kind: "value"; text: string; value: Sourced<unknown> };

/** Splits grounded text into text and value segments so every figure on screen links to its source. */
export function renderSegments(text: string, values: Map<string, Sourced<unknown>>): Segment[] {
  const out: Segment[] = [];
  let last = 0;
  for (const m of text.matchAll(PLACEHOLDER)) {
    const idx = m.index ?? 0;
    if (idx > last) out.push({ kind: "text", text: text.slice(last, idx) });
    const v = values.get(m[1]);
    out.push(v ? { kind: "value", text: formatValue(v.value, v.unit), value: v } : { kind: "text", text: "n/a" });
    last = idx + m[0].length;
  }
  if (last < text.length) out.push({ kind: "text", text: text.slice(last) });
  return out;
}

export function renderGrounded(text: string, values: Map<string, Sourced<unknown>>): string {
  return renderSegments(text, values)
    .map((s) => s.text)
    .join("");
}
