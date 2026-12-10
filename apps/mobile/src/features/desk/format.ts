export function usd(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—'
  const abs = Math.abs(value)
  const digits = abs >= 1000 ? 0 : abs >= 1 ? 2 : abs >= 0.01 ? 4 : 6
  return `${value < 0 ? '-' : ''}$${abs.toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: digits > 2 ? 0 : digits })}`
}

export function price(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—'
  if (value >= 1) return `$${value.toLocaleString('en-US', { maximumFractionDigits: 4 })}`
  return `$${value.toPrecision(4)}`
}

export function bps(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—'
  if (value >= 100) return `${(value / 100).toFixed(1)}%`
  return `${Math.round(value)} bps`
}

/** A Token-2022 transfer tax rate: 500 bps is "5%", 50 bps is "0.5%". */
export function taxPct(bpsValue: number): string {
  return `${Number((bpsValue / 100).toFixed(2))}%`
}

export function days(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—'
  if (!Number.isFinite(value)) return 'no volume'
  if (value < 1) return `${Math.max(1, Math.round(value * 24))}h`
  return `${value.toFixed(value >= 10 ? 0 : 1)}d`
}

export function when(iso: string): string {
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return iso
  return new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

/** Large bags stay in digits. toPrecision() turns 333,300 into 3.333e+5. */
export function tokenAmount(value: number): string {
  if (!Number.isFinite(value)) return '0'
  const abs = Math.abs(value)
  if (abs >= 100) return value.toLocaleString('en-US', { maximumFractionDigits: 0 })
  if (abs >= 1) return value.toLocaleString('en-US', { maximumFractionDigits: 2 })
  return value.toPrecision(4)
}

export function shortMint(mint: string): string {
  if (mint.length < 12) return mint
  return `${mint.slice(0, 4)}…${mint.slice(-4)}`
}

/** Pulls a Solana address out of a raw QR, a Solscan link, or a Solana Pay URL. */
export function mintFromScan(raw: string): string | null {
  const match = raw.trim().match(/[1-9A-HJ-NP-Za-km-z]{32,44}/)
  return match?.[0] ?? null
}
