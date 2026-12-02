import type { Provider, Source, Sourced, Unit } from "./types";

/** FNV-1a over a string, two seeds, 10 hex chars. Pure and stable across runs. */
export function hashId(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x5bd1e995) >>> 0;
  }
  return (h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0")).slice(0, 10);
}

function stableParams(params: Record<string, string>): string {
  return Object.keys(params)
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join("&");
}

export function makeSource(
  provider: Provider,
  endpoint: string,
  params: Record<string, string>,
  fetchedAt: string,
): Source {
  return { provider, endpoint, params, fetchedAt };
}

/** Wrap one field of an outside response. `path` names the field so two values from one response get different ids. */
export function sourced<T>(
  value: T,
  source: Source,
  path: string,
  opts: { unit?: Unit; label?: string; estimate?: boolean } = {},
): Sourced<T> {
  const id = hashId(
    [source.provider, source.endpoint, stableParams(source.params), source.fetchedAt, path].join("|"),
  );
  return { id, value, source, ...opts };
}

/** A value computed by the core from other sourced values. */
export function derive<T>(
  fn: string,
  value: T,
  inputs: Array<Sourced<unknown> | undefined | null>,
  at: string,
  opts: { unit?: Unit; label?: string; estimate?: boolean; key?: string } = {},
): Sourced<T> {
  const ids = inputs.filter((x): x is Sourced<unknown> => !!x).map((x) => x.id);
  const source = makeSource("steward", `core/${fn}`, { inputs: ids.join(",") }, at);
  const id = hashId(["steward", fn, ids.join(","), opts.key ?? "", JSON.stringify(value)].join("|"));
  return { id, value, source, derivedFrom: ids, unit: opts.unit, label: opts.label, estimate: opts.estimate };
}

export type ValueRegistry = Map<string, Sourced<unknown>>;

export function registry(values: Array<Sourced<unknown> | undefined | null>): ValueRegistry {
  const m: ValueRegistry = new Map();
  for (const v of values) if (v) m.set(v.id, v);
  return m;
}
