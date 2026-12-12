import type { RowSources } from '@steward-pocket/desk'
export type HolderRace = {
  shareNowPct: number
  shareThenPct: number
  deltaPp: number
  sellers: number
  considered: number
  flagged: boolean
}

export type ExitRow = {
  mint: string
  symbol: string
  name: string
  balanceTokens: number
  priceUsd: number
  quotedUsd: number
  realisableUsd: number | null
  haircutBps: number | null
  impactAtFullBps: number | null
  daysToExit: number | null
  dailyCapacityUsd: number | null
  reserveUsd: number | null
  volumeH1Usd: number | null
  volumeH24Usd: number | null
  priceChange1hPct?: number | null
  priceChange24hPct?: number | null
  poolAddress: string | null
  holder: HolderRace | null
  lpRemovedPct: number | null
  impactSource: 'jupiter' | 'paper-reserve'
  /** Token-2022 transfer tax rate in bps. 0 for none, null when the chain read failed, missing from an older proxy. */
  transferTaxBps?: number | null
  /** USD the tax takes from selling the whole position. Already out of realisableUsd. */
  transferTaxUsd?: number | null
  /** Guards that would hold a sale right now: "LP pull", "Holder race", "Cooldown". Missing from an older proxy. */
  heldBy?: string[]
  /** Mint authority, freeze authority and honeypot flag. Missing from an older proxy. */
  security?: { mintAuthority: string | null; freezeAuthority: string | null; honeypot: string | null } | null
  /** Where each figure came from. Missing from an older proxy and from sample rows. */
  sources?: RowSources
  quoteRank: number
  exitRank: number
  harderThanQuote: boolean
}

export type TrancheView = {
  index: number
  at: string
  sizeTokens: number
  expectedImpactBps: number
  expectedOutUsd: number
  status: 'pending' | 'signed' | 'blocked'
  signature?: string
  paper: boolean
  paperFillUsd?: number
  blockReason?: string
}

export type RunView = {
  id: string
  wallet: string
  mode: 'judge' | 'live'
  rule: string
  defaultsUsed: string[]
  label: string
  deadline: string
  volumeAssumed: boolean
  killed: boolean
  row: ExitRow
  tranches: TrancheView[]
  mandate: {
    sellFraction: number
    deadlineHours: number
    maxImpactBps: number
    maxParticipationPct: number
    minPriceUsd?: number
    mode: 'judge' | 'live'
    trigger?: TriggerView
  }
  /** Set on a run with a trigger. Missing from an older proxy. */
  watch?: WatchView | null
  /** Launch stage when planned. Missing from an older proxy. */
  launch?: LaunchView | null
}

/** The part of a sale that passes every check in a quiet hour. The server works it out and checks it again before signing. */
export type FitView = { sizeTokens: number; usd: number; plannedTokens: number }

/** Where the rest of a part-signed sale went. No time means no hour was left before the deadline. */
export type RestView = { sizeTokens: number; at: string | null; index: number | null }

/** What Steward's fixed rules say about the next sale. Advice only: it never changes the sale. */
export type AdviceView = {
  /** Set when the sale is due and only a smaller one fits this hour. Missing from an older server. */
  fit?: FitView | null
  trancheIndex: number
  action: 'continue' | 'slow' | 'speed_up' | 'pause' | 'abort'
  reason: string
  at: string
}

/** Start condition of an armed exit. Any one condition fires it. */
export type TriggerView = {
  priceBelowUsd?: number
  priceAboveUsd?: number
  trailingPct?: number
  onDevSell?: boolean
  onHolderAlarm?: boolean
  watchHours: number
}

export type WatchView = {
  armedAt: string
  armPriceUsd: number
  endsAt: string
  peakUsd: number | null
  checkedAt: string | null
  note: string | null
  marketPriceUsd: number | null
  probePriceUsd: number | null
  firedAt?: string
  reason?: string
  kind?: 'stop' | 'take_profit' | 'trailing' | 'holders' | 'dev'
  endedAt?: string
  endReason?: string
}

export type GuardTrailEntry = { guard: string; pass: boolean; detail: string; unavailable?: boolean }

export type GuardOutcome =
  | { pass: true; trail: GuardTrailEntry[] }
  | { pass: false; guard: string; reason: string; action: 'block' | 'pause'; trail: GuardTrailEntry[] }

export type SignRequest =
  | { kind: 'devnet-memo'; cluster: 'devnet'; memo: string; note: string }
  | { kind: 'jupiter-swap'; cluster: 'mainnet'; transaction: string; outUsd: number }

export type UnpricedHolding = {
  priced: false
  mint: string
  symbol: string
  name: string
  balanceTokens: number
  program: 'spl' | 'token-2022' | 'native'
  reason: string
}

export type BookResponse = {
  mode: 'judge' | 'live'
  bookKind: 'fixture' | 'paper' | 'wallet'
  label: string
  note: string
  attribution: string
  rows: ExitRow[]
  unpriced?: UnpricedHolding[]
  errors?: string[]
  budget?: { used: number; limit: number; perk: boolean; remaining: number | null }
}

export type TokenResponse = {
  source: 'coingecko' | 'fixture'
  attribution: string
  label: string
  priced?: boolean
  reason?: string
  mint?: string
  row?: ExitRow
  decimals?: number
  security?: { mintAuthority: string | null; freezeAuthority: string | null; honeypot: string | null }
  /** Bonding curve or graduated, read from the pool DEX ids CoinGecko returned. */
  launch?: LaunchView | null
  /** Largest single trade in the main pool over the last hour, in USD. */
  largestTradeUsd?: number | null
}

/** Launch stage. A StonkFun coin carries its graduation time, which the launch cooldown reads. */
export type LaunchView = {
  stage: 'curve' | 'graduated'
  launchpad: string
  venue: string
  note: string
  graduatedAt?: string | null
}

/** Hackathon kit phrase. The on-chain line next to the GeckoTerminal logo is in the attribution footer. */
export const ATTRIBUTION = 'Data by Coingecko API'

export type TrendingRow = {
  mint: string
  symbol: string
  name: string
  pool: string
  dex: string
  priceUsd: number
  change1hPct: number | null
  change24hPct: number | null
  reserveUsd: number | null
  volumeH24Usd: number | null
  /** Top list only: CoinGecko market cap rank across all coins, and market cap. */
  rank?: number | null
  marketCapUsd?: number | null
}

/** One lamp of the replay's checks stage: lit green, lit red, grey when the check could not run, dark when the chain stopped before it. */
export type ReplayLamp = {
  guard: string
  label: string
  state: 'pass' | 'fail' | 'unavailable' | 'idle'
  detail: string
}

export type ReplayStageId = 'rule' | 'mandate' | 'plan' | 'checks' | 'fill' | 'score' | 'receipt'

/** One step of the trade replay, read by the proxy from one event in the run's log. */
export type ReplayStep = {
  position: number
  eventId: string
  eventType: string
  at: string
  stage: ReplayStageId
  title: string
  lines: string[]
  trancheIndex: number | null
  lamps: ReplayLamp[] | null
  tone: 'neutral' | 'good' | 'warn' | 'bad'
  link: string | null
}

export type ReplayView = {
  runId: string
  mode: 'judge' | 'live'
  symbol: string
  stages: Array<{ id: ReplayStageId; name: string; does: string }>
  steps: ReplayStep[]
  /** What the run applies when it sells. Missing from an older proxy. */
  execution?: { slippageBps: number | null; slippageCeilingBps: number; scheduleMoved: boolean }
}

/** One signed tranche's fill against the pool. Negative bps is worse than the market. */
export type FillScoreView = {
  trancheIndex: number
  at: string
  paper: boolean
  usdReceived: number
  fillPriceUsd: number
  marketPriceUsd: number | null
  bps: number | null
  exTaxBps: number | null
  tradeCount: number
  windowSeconds: number | null
  note: string | null
  signature: string | null
}

export type FillSummaryView = { fills: FillScoreView[]; averageBps: number | null; scored: number }
