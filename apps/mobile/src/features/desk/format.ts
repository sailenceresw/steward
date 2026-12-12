export function usd(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—'
  const abs = Math.abs(value)
  const digits = abs >= 1000 ? 0 : abs >= 1 ? 2 : abs >= 0.01 ? 4 : 6
  return `${value < 0 ? '-' : ''}$${abs.toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: digits > 2 ? 0 : digits })}`
}

const SUBSCRIPT = '₀₁₂₃₄₅₆₇₈₉'

/**
 * A number under 1 with four significant digits and never an exponent.
 * From four zeros after the point the zeros are counted, as GeckoTerminal does:
 * 0.0001897 stays as it is, 0.000001897 is 0.0₅1897.
 */
export function small(value: number): string {
  const abs = Math.abs(value)
  if (abs === 0) return '0'
  const [mantissa, exponent] = abs.toExponential(3).split('e')
  const zeros = -Number(exponent) - 1
  const digits = mantissa.replace('.', '').replace(/0+$/, '') || '0'
  const sign = value < 0 ? '-' : ''
  if (zeros < 0) return `${sign}${abs.toLocaleString('en-US', { maximumFractionDigits: 4 })}`
  if (zeros < 4) return `${sign}0.${'0'.repeat(zeros)}${digits}`
  const count = String(zeros)
    .split('')
    .map((d) => SUBSCRIPT[Number(d)])
    .join('')
  return `${sign}0.0${count}${digits}`
}

export function price(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—'
  if (Math.abs(value) >= 1) return `$${value.toLocaleString('en-US', { maximumFractionDigits: value >= 1000 ? 2 : 4 })}`
  return `$${small(value)}`
}

/** Basis points as a percent people can read: 270 is "2.7%", 15 is "0.15%". */
export function bps(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—'
  if (value >= 100) return `${(value / 100).toFixed(1)}%`
  if (value > 0 && value < 1) return '<0.01%'
  return `${Number((value / 100).toFixed(2))}%`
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

/**
 * A line from the recorded log, in the phone's own units: "34 bps" is "0.34%" and "12-12 04:33 UTC" is
 * the local time, as on every other screen. The log has no year, so it comes from the step's own time.
 */
export function logLine(text: string, at: string): string {
  return text
    .replace(/(-?\d[\d,]*(?:\.\d+)?) bps/g, (_, n: string) => `${Number((Number(n.replace(/,/g, '')) / 100).toFixed(2))}%`)
    .replace(/(\d\d)-(\d\d) (\d\d:\d\d) UTC/g, (_, month: string, day: string, time: string) => {
      const iso = (year: number) => `${year}-${month}-${day}T${time}:00.000Z`
      const year = new Date(at).getUTCFullYear()
      // A plan made in December can end in January.
      return when(iso(Date.parse(iso(year)) < Date.parse(at) - 180 * 86_400_000 ? year + 1 : year))
    })
}

/**
 * A token amount people can read at a glance: 333,300, then 683.32M and 1.25B,
 * the same as the replay. Never an exponent such as 3.333e+5.
 */
export function tokenAmount(value: number): string {
  if (!Number.isFinite(value)) return '0'
  const abs = Math.abs(value)
  if (abs >= 1e12) return `${(value / 1e12).toFixed(2)}T`
  if (abs >= 1e9) return `${(value / 1e9).toFixed(2)}B`
  if (abs >= 1e6) return `${(value / 1e6).toFixed(2)}M`
  if (abs >= 100) return value.toLocaleString('en-US', { maximumFractionDigits: 0 })
  if (abs >= 1) return value.toLocaleString('en-US', { maximumFractionDigits: 2 })
  return small(value)
}

export function shortMint(mint: string): string {
  if (mint.length < 12) return mint
  return `${mint.slice(0, 4)}…${mint.slice(-4)}`
}

/** Pulls a Solana address out of a raw QR, a Solscan link, or a Solana Pay URL. */
/**
 * The address in a scan or a paste: a `solana:<address>` link, as most wallet Receive QRs hold,
 * or any Solana address in the text. The server then says whether it is a wallet or a mint.
 */
export function addressFromScan(raw: string): string | null {
  const text = raw.trim()
  const link = text.match(/^solana:([1-9A-HJ-NP-Za-km-z]{32,44})(?:[?#/]|$)/i)
  if (link) return link[1]
  // A whole run of base58, so the first 44 characters of a transaction signature do not pass as an address.
  return text.match(/[1-9A-HJ-NP-Za-km-z]+/g)?.find((run) => run.length >= 32 && run.length <= 44) ?? null
}

export function mintFromScan(raw: string): string | null {
  const match = raw.trim().match(/[1-9A-HJ-NP-Za-km-z]{32,44}/)
  return match?.[0] ?? null
}
