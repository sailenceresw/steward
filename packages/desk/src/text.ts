/**
 * USD inside a sentence: $192,168 for a pool, $1,959.22 for a sale, $0.000001897 for a
 * token price. Never an exponent and never a run of raw float digits.
 */
export function usdText(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "unknown";
  const abs = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (abs === 0) return "$0";
  if (abs >= 1000) return `${sign}$${abs.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
  if (abs >= 1) return `${sign}$${abs.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
  const decimals = Math.min(20, 3 - Math.floor(Math.log10(abs)));
  return `${sign}$${abs.toFixed(decimals).replace(/\.?0+$/, "")}`;
}
