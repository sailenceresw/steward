import { createMMKV } from 'react-native-mmkv'
import { defaultApiUrl } from '@/features/desk/prefs'

const storage = createMMKV({ id: 'steward-pocket-retain' })

export type WatchItem = { mint: string; symbol: string; addedAt: string }

export type PriceAlert = {
  mint: string
  symbol: string
  aboveUsd: number | null
  belowUsd: number | null
  liquidityDropPct: number | null
  baselineReserveUsd: number | null
  /** Tokens to prefill on the sell screen when the alert opens. */
  sizeTokens: number | null
}

export type HistoryEntry = {
  id: string
  mint: string
  symbol: string
  tokens: number
  usd: number | null
  signature: string
  at: string
  paper: boolean
  savedUsd: number | null
  chunkIndex: number | null
  chunks: number | null
  gainGbp: number | null
}

export type CostPoolRecord = { mint: string; tokens: number; costGbp: number; updatedAt: string }

function readJson<T>(key: string, fallback: T): T {
  const raw = storage.getString(key)
  if (!raw) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

function writeJson(key: string, value: unknown) {
  storage.set(key, JSON.stringify(value))
}

export function readWatch(): WatchItem[] {
  return readJson('watch', [])
}

export function pinWatch(mint: string, symbol: string) {
  const next = readWatch().filter((item) => item.mint !== mint)
  next.unshift({ mint, symbol, addedAt: new Date().toISOString() })
  writeJson('watch', next.slice(0, 12))
}

export function unpinWatch(mint: string) {
  writeJson(
    'watch',
    readWatch().filter((item) => item.mint !== mint),
  )
}

export function readAlerts(): PriceAlert[] {
  return readJson('alerts', [])
}

export function saveAlert(alert: PriceAlert) {
  const next = readAlerts().filter((item) => item.mint !== alert.mint)
  next.unshift(alert)
  writeJson('alerts', next)
}

export function readHistory(): HistoryEntry[] {
  return readJson('history', [])
}

export function pushHistory(entry: HistoryEntry) {
  writeJson('history', [entry, ...readHistory().filter((item) => item.id !== entry.id)].slice(0, 100))
}

/**
 * A sale of an exit the wallet has signed and the server has not recorded yet. Kept until it is, so a lost
 * connection or a closed app cannot make a signed sale look unsigned. landed is true once there is nothing
 * left to confirm on the network.
 */
export type SignedSale = { runId: string; index: number; landed: boolean; entry: HistoryEntry }

export function readSignedSales(runId: string): SignedSale[] {
  return readJson<SignedSale[]>('signedSales', []).filter((sale) => sale.runId === runId)
}

export function saveSignedSale(sale: SignedSale) {
  const others = readJson<SignedSale[]>('signedSales', []).filter((item) => item.entry.signature !== sale.entry.signature)
  writeJson('signedSales', [sale, ...others])
}

export function dropSignedSale(signature: string) {
  writeJson(
    'signedSales',
    readJson<SignedSale[]>('signedSales', []).filter((item) => item.entry.signature !== signature),
  )
}

export function readPool(mint: string): CostPoolRecord | null {
  return readJson<CostPoolRecord[]>('pools', []).find((pool) => pool.mint === mint) ?? null
}

export function writePool(pool: CostPoolRecord) {
  const next = readJson<CostPoolRecord[]>('pools', []).filter((item) => item.mint !== pool.mint)
  next.unshift(pool)
  writeJson('pools', next)
}

export function readGbpPerUsd(): number | null {
  const n = Number(storage.getString('gbpPerUsd'))
  return n > 0 ? n : null
}

export function writeGbpPerUsd(rate: number) {
  storage.set('gbpPerUsd', String(rate))
}

export function readGainsThisYear(now = new Date()): number {
  const start = Date.UTC(now.getUTCMonth() < 3 || (now.getUTCMonth() === 3 && now.getUTCDate() < 6) ? now.getUTCFullYear() - 1 : now.getUTCFullYear(), 3, 6)
  return readHistory()
    .filter((entry) => Date.parse(entry.at) >= start && entry.gainGbp !== null)
    .reduce((sum, entry) => sum + (entry.gainGbp ?? 0), 0)
}

export function readCheckedAt(): number {
  return Number(storage.getString('checkedAt') ?? 0) || 0
}

export function markChecked(at = Date.now()) {
  storage.set('checkedAt', String(at))
}

export function readApiUrl(): string {
  const prefs = createMMKV({ id: 'steward-pocket-desk' })
  return (prefs.getString('apiUrl') || defaultApiUrl()).replace(/\/$/, '')
}

/** An exit armed on this phone. History lists it, and it can be planned again if the server loses it. */
export type ArmedExit = { id: string; mint: string; symbol: string; rule: string; at: string; paper: boolean }

export function rememberExit(exit: ArmedExit) {
  writeJson('exits', [exit, ...readExits().filter((item) => item.id !== exit.id)].slice(0, 20))
}

export function readExits(): ArmedExit[] {
  return readJson('exits', [])
}

export function readExit(id: string): ArmedExit | null {
  return readExits().find((item) => item.id === id) ?? null
}

/** The wallet last used for an exit, so the background check can read its alerts without the wallet app. */
export function readAlertWallet(): string | null {
  return storage.getString('alertWallet') ?? null
}

export function rememberAlertWallet(address: string) {
  storage.set('alertWallet', address)
}

/** Server alert ids already shown as a notification, newest first, capped. */
export function readSeenAlerts(): string[] {
  return readJson<string[]>('seenAlerts', [])
}

export function markAlertsSeen(ids: string[]) {
  if (!ids.length) return
  writeJson('seenAlerts', [...ids, ...readSeenAlerts().filter((id) => !ids.includes(id))].slice(0, 200))
}

/** True once the first-launch welcome has been closed. Later launches go straight to Portfolio. */
export function readWelcomeSeen(): boolean {
  return storage.getString('welcomeSeen') === '1'
}

export function markWelcomeSeen() {
  storage.set('welcomeSeen', '1')
}
