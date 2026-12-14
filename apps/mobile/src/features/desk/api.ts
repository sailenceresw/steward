import type { Candle, ChartInterval } from '@steward-pocket/desk'
import { useSyncExternalStore } from 'react'
import type { AdviceView, BookResponse, FillSummaryView, FitView, GuardOutcome, ReplayView, RestView, RunView, SignRequest, TokenResponse, TrendingRow } from '@/features/desk/types'

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
  }
}

/** Render's free instance sleeps. The first request can take about a minute. */
const WAKE_AFTER_MS = 3_000
const REQUEST_TIMEOUT_MS = 70_000
const wakeListeners = new Set<() => void>()
let slowRequests = 0

function setSlow(delta: number) {
  const before = slowRequests > 0
  slowRequests = Math.max(0, slowRequests + delta)
  if (before !== slowRequests > 0) {
    for (const listener of wakeListeners) listener()
  }
}

/** True while a proxy call has been waiting long enough to be a cold start. */
export function useApiWaking(): boolean {
  return useSyncExternalStore(
    (listener) => {
      wakeListeners.add(listener)
      return () => wakeListeners.delete(listener)
    },
    () => slowRequests > 0,
    () => false,
  )
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const controller = new AbortController()
  const kill = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  let markedSlow = false
  const slow = setTimeout(() => {
    markedSlow = true
    setSlow(1)
  }, WAKE_AFTER_MS)
  let res: Response
  try {
    res = await fetch(url, { ...init, signal: controller.signal })
  } catch (err) {
    const raw = err instanceof Error ? err.message : ''
    if (/malformed|unknown protocol|invalid url/i.test(raw)) {
      throw new ApiError('That server address is not valid. Open Settings and set the Steward server again.', 0)
    }
    if (controller.signal.aborted) {
      throw new ApiError('The server is still waking up. Wait a moment and try again.', 0)
    }
    throw new ApiError("Steward's server did not answer. Check your connection and try again.", 0)
  } finally {
    clearTimeout(kill)
    clearTimeout(slow)
    if (markedSlow) setSlow(-1)
  }
  const body = (await res.json().catch(() => null)) as { error?: string } | null
  if (!res.ok) throw new ApiError(body?.error || `Steward's server answered with error ${res.status}. Try again.`, res.status)
  return body as T
}

export function fetchBook(apiUrl: string, wallet: string, mode: 'judge' | 'live', cluster: 'devnet' | 'mainnet') {
  const q = new URLSearchParams({ wallet, mode, cluster })
  return request<BookResponse>(`${apiUrl}/v1/book?${q}`)
}

/** Wallet or mint, decided on the server from the chain: a token mint account is a mint, anything else is a wallet. */
export function resolveAddress(apiUrl: string, address: string) {
  return request<{ address: string; kind: 'wallet' | 'mint' }>(`${apiUrl}/v1/resolve?${new URLSearchParams({ address })}`)
}

export function fetchToken(apiUrl: string, mint: string, wallet: string, mode: 'judge' | 'live', positionUsd = 2000) {
  const q = new URLSearchParams({ wallet, mode, positionUsd: String(positionUsd) })
  return request<TokenResponse>(`${apiUrl}/v1/tokens/${mint}?${q}`)
}

/** Price candles for the chart. An older server has no chart route and answers with an error. */
export function fetchChart(apiUrl: string, mint: string, wallet: string, interval: ChartInterval) {
  const q = new URLSearchParams({ wallet, interval })
  return request<{ source: 'coingecko' | 'fixture'; candles: Candle[]; fetchedAt: string }>(`${apiUrl}/v1/tokens/${mint}/chart?${q}`)
}

/** An older server has no advice route and answers 404. The run screen then shows no advice. */
export function fetchAdvice(apiUrl: string, id: string) {
  return request<{ advice: AdviceView | null; source?: 'coingecko' | 'fixture' }>(`${apiUrl}/v1/runs/${id}/advice`)
}

export function planExit(apiUrl: string, body: Record<string, unknown>) {
  return request<{ kind: 'question'; question: string } | { kind: 'plan'; run: RunView; source: string }>(`${apiUrl}/v1/plan`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export function createRun(apiUrl: string, body: Record<string, unknown>) {
  return request<{ kind: 'run'; run: RunView; source: string }>(`${apiUrl}/v1/runs`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export function fetchRun(apiUrl: string, id: string) {
  return request<{ run: RunView }>(`${apiUrl}/v1/runs/${id}`)
}

/** Each signed tranche's fill against the market, and the run's average. */
export function fetchFills(apiUrl: string, id: string) {
  return request<FillSummaryView>(`${apiUrl}/v1/runs/${id}/fills`)
}

/** The run's log read as the stages of an exit. */
export function fetchReplay(apiUrl: string, id: string) {
  return request<ReplayView>(`${apiUrl}/v1/runs/${id}/replay`)
}

/** `sizeTokens` asks for a smaller sale than planned. The server refuses a larger one and runs every check at that size. */
export function checkTranche(apiUrl: string, id: string, index: number, acknowledgeHolder = false, sizeTokens?: number) {
  return request<{ outcome: GuardOutcome; sign: SignRequest | null; fit?: FitView | null }>(`${apiUrl}/v1/runs/${id}/tranches/${index}/check`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ acknowledgeHolder, ...(sizeTokens === undefined ? {} : { sizeTokens }) }),
  })
}

export function recordTranche(apiUrl: string, id: string, index: number, signature: string) {
  return request<{ recorded: boolean; run: RunView; rest?: RestView | null }>(`${apiUrl}/v1/runs/${id}/tranches/${index}/record`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ signature }),
  })
}

export type DripResult = { wallet: string; sent: boolean; lamports: string; signature?: string; reason?: string }

/** Small devnet transfer from the proxy, so a judge can pay the memo fee without leaving the app. */
export function requestDevnetDrip(apiUrl: string, wallet: string) {
  return request<DripResult>(`${apiUrl}/v1/devnet/drip`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ wallet }),
  })
}

export function fetchAlerts(apiUrl: string, wallet: string) {
  return request<{ alerts: { id: string; kind: 'due' | 'blocked' | 'fired'; title: string; body: string; createdAt: string; runId: string }[] }>(
    `${apiUrl}/v1/alerts?wallet=${wallet}`,
  )
}

export function registerDevice(apiUrl: string, wallet: string, pushToken: string) {
  return request<{ ok: boolean }>(`${apiUrl}/v1/devices`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ wallet, pushToken }),
  })
}

export type WatchRow = {
  mint: string
  symbol: string
  name: string
  priced: boolean
  priceUsd: number | null
  change1hPct: number | null
  change24hPct: number | null
  reserveUsd: number | null
  volumeH1Usd: number | null
  volumeH24Usd: number | null
  lpRemovedPct: number | null
  haircutBps: number | null
  risk: number | null
  riskLabel: 'calm' | 'watch' | 'hot' | null
  /** Mint authority, freeze authority and honeypot flag. Missing when CoinGecko token info was not read, or from an older proxy. */
  security?: { mintAuthority: string | null; freezeAuthority: string | null; honeypot: string | null }
  reason?: string
  source: 'coingecko' | 'fixture'
}

export function fetchWatch(apiUrl: string, mints: string[]) {
  const q = new URLSearchParams({ mints: mints.join(',') })
  return request<{ rows: WatchRow[]; ttlMs: number }>(`${apiUrl}/v1/watch?${q}`)
}

/** Trending Solana tokens from CoinGecko on-chain trending pools. One list for every phone, cached on the proxy. */
export function fetchTrending(apiUrl: string) {
  return request<{ rows: TrendingRow[]; ttlMs: number; source: 'coingecko' | 'fixture'; note?: string }>(`${apiUrl}/v1/trending`)
}

/** One page of every ranked Solana token, largest CoinGecko market cap first, stablecoins left out. */
export function fetchAll(apiUrl: string, page: number) {
  return request<{ rows: TrendingRow[]; more: boolean; page: number; note?: string }>(`${apiUrl}/v1/all?page=${page}`)
}

/** Solana tokens by name, symbol or address, the most traded first. Covers tokens with no CoinGecko rank. */
export function searchTokens(apiUrl: string, q: string) {
  return request<{ rows: TrendingRow[]; note?: string }>(`${apiUrl}/v1/search?${new URLSearchParams({ q })}`)
}

export function fetchPriceOn(apiUrl: string, mint: string, date: string) {
  const q = new URLSearchParams({ mint, date })
  return request<{ priced: boolean; priceUsd?: number; reason?: string }>(`${apiUrl}/v1/price-on?${q}`)
}

export function sellChunk(apiUrl: string, body: Record<string, unknown>) {
  return request<{ sign: SignRequest }>(`${apiUrl}/v1/sell-chunk`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export function genesisChallenge(apiUrl: string, wallet: string) {
  return request<{ nonce: string; message: string }>(`${apiUrl}/v1/genesis/challenge`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ wallet }),
  })
}

export function genesisVerify(apiUrl: string, nonce: string, signatureBase64: string) {
  return request<{ perk: boolean; reason: string; mints: string[] }>(`${apiUrl}/v1/genesis/verify`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ nonce, signatureBase64 }),
  })
}
