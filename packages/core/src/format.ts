import type { Unit } from "./types";

function sig(n: number, digits = 4): string {
  if (n === 0) return "0";
  const abs = Math.abs(n);
  if (abs >= 1) return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
  // Number(...).toString() writes 0.0000001897 as "1.897e-7". toFixed() never uses an exponent.
  const decimals = Math.min(20, digits - 1 - Math.floor(Math.log10(abs)));
  return n.toFixed(decimals).replace(/\.?0+$/, "");
}

function compact(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (abs >= 1e4) return `${(n / 1e3).toFixed(1)}K`;
  return sig(n);
}

/** Formats a number for display. All digits a user sees go through here. */
export function formatValue(value: unknown, unit?: Unit): string {
  if (value === null || value === undefined) return "n/a";
  if (typeof value === "boolean") return value ? "yes" : "no";
  if (typeof value === "string") {
    if (unit === "time") return value.replace("T", " ").replace(/:\d\d(\.\d+)?Z$/, " UTC");
    return value;
  }
  if (typeof value !== "number") return String(value);
  if (!Number.isFinite(value)) return value > 0 ? "no clean exit" : "n/a";
  switch (unit) {
    case "usd": {
      const abs = Math.abs(value);
      const s =
        abs >= 1
          ? abs.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
          : sig(abs, 3);
      return `${value < 0 ? "-" : ""}$${s}`;
    }
    case "price":
      return `$${sig(value, 4)}`;
    case "bps":
      return `${value.toFixed(0)} bps`;
    case "pct":
      return `${value.toFixed(value !== 0 && Math.abs(value) < 1 ? 2 : 1)}%`;
    case "pp":
      return `${value > 0 ? "+" : ""}${value.toFixed(2)} pp`;
    case "days":
      return value < 0.05 ? "under 1 hour" : `${value.toFixed(1)} days`;
    case "hours":
      return `${value.toFixed(0)} h`;
    case "tokens":
      return compact(value);
    case "count":
      return Math.round(value).toLocaleString("en-US");
    case "ratio":
      return value.toFixed(2);
    default:
      return sig(value);
  }
}
