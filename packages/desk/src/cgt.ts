/**
 * UK Capital Gains Tax preview for a crypto disposal.
 * Share matching follows HMRC's Cryptoassets Manual, CRYPTO22200:
 * https://www.gov.uk/hmrc-internal-manuals/cryptoassets-manual/crypto22200
 * and the order in CRYPTO22250 (same day, then the 30 days after the disposal, then the Section 104 pool):
 * https://www.gov.uk/hmrc-internal-manuals/cryptoassets-manual/crypto22250
 * Figures checked against GOV.UK on 7 Dec 2026:
 * - Annual exempt amount £3,000 for 2024/25, 2025/26 and 2026/27
 *   (https://www.gov.uk/guidance/capital-gains-tax-rates-and-allowances, updated 13 Apr 2026).
 * - Individual rates 18% and 24% from 30 Oct 2024, and still from 6 Apr 2026
 *   (https://www.gov.uk/capital-gains-tax/rates).
 * - Basic rate band £37,700 in the 2026/27 worked example on that page.
 * Current-year losses are set against gains before the annual exempt amount (TCGA 1992).
 * They are not floored away. Losses brought into this estimate are current-year losses, so they
 * reduce the gain even when that leaves some of the £3,000 unused. Brought-forward losses, which
 * HMRC will not let you use below the exempt amount, are not applied here.
 * This is an estimate. It is not tax advice and it does not file anything.
 */

export const CGT = {
  annualExemptGbp: 3_000,
  basicRate: 0.18,
  higherRate: 0.24,
  /** Unused basic-rate band starts from this, after taxable income. 2026/27 example. */
  basicBandGbp: 37_700,
  taxYearStart: { month: 4, day: 6 },
} as const

export type CostPool = { tokens: number; costGbp: number }

export type CgtEstimate = {
  proceedsGbp: number
  costGbp: number
  gainGbp: number
  allowanceLeftGbp: number
  taxableGbp: number
  taxGbp: number
  /** Share of this sale whose gain stays inside the remaining allowance. 1 means the whole sale. */
  fractionUnderAllowance: number
  rate: "basic" | "higher" | "split"
  basicSliceGbp: number
  higherSliceGbp: number
  warnings: string[]
}

/** 6 April, using UTC midnight as the boundary. UK local midnight can differ by an hour. */
export function taxYearStartUtc(now: Date): Date {
  const year = now.getUTCFullYear()
  const thisYear = Date.UTC(year, CGT.taxYearStart.month - 1, CGT.taxYearStart.day)
  return new Date(now.getTime() >= thisYear ? thisYear : Date.UTC(year - 1, CGT.taxYearStart.month - 1, CGT.taxYearStart.day))
}

export function inTaxYear(at: string, now: Date): boolean {
  const t = Date.parse(at)
  if (!Number.isFinite(t)) return false
  return t >= taxYearStartUtc(now).getTime() && t <= now.getTime()
}

/** Section 104 pool: add tokens at their allowable cost. Average cost is cost / tokens. */
export function addToPool(pool: CostPool, tokens: number, costGbp: number): CostPool {
  if (!(tokens > 0) || !(costGbp >= 0)) return pool
  return { tokens: pool.tokens + tokens, costGbp: pool.costGbp + costGbp }
}

/**
 * Section 104 disposal. Cost taken out is the pool average times the tokens sold.
 * Selling more than the pool costs the whole remaining pool and does not invent a cost for the extra.
 */
export function disposeFromPool(pool: CostPool, tokens: number, proceedsGbp: number): { gainGbp: number; costGbp: number; remaining: CostPool } {
  const sell = Math.max(0, tokens)
  const matched = pool.tokens > 0 ? Math.min(sell, pool.tokens) : 0
  const cost = pool.tokens > 0 ? (pool.costGbp * matched) / pool.tokens : 0
  const remaining: CostPool = {
    tokens: Math.max(0, pool.tokens - matched),
    costGbp: Math.max(0, pool.costGbp - cost),
  }
  return { gainGbp: proceedsGbp - cost, costGbp: cost, remaining }
}

export function sameDayWarning(lots: Array<{ at: string }>, saleAt: string): string | null {
  const sale = saleAt.slice(0, 10)
  const hit = lots.some((lot) => lot.at.slice(0, 10) === sale)
  return hit
    ? "Same-day rule: tokens bought and sold on the same day are matched to each other before the Section 104 pool. Enter that buy as its own cost, not as part of the old pool."
    : null
}

/** The 30-day rule matches a sale to tokens bought in the next 30 days. A past buy is not that match. */
export function bedAndBreakfastWarning(): string {
  return "30-day rule: if you buy this token again within 30 days of the sale, HMRC matches that later buy to this sale instead of the Section 104 pool. This preview cannot see a buy that has not happened."
}

export type Acquisition = { at: string; tokens: number; costGbp: number }

/** Whole UTC days from the sale date to the buy date. Same calendar day is 0. */
export function daysAfterSale(saleAt: string, buyAt: string): number | null {
  const sale = Date.parse(`${saleAt.slice(0, 10)}T00:00:00.000Z`)
  const buy = Date.parse(`${buyAt.slice(0, 10)}T00:00:00.000Z`)
  if (!Number.isFinite(sale) || !Number.isFinite(buy)) return null
  return Math.round((buy - sale) / 86_400_000)
}

export type ShareMatch = {
  gainGbp: number
  costGbp: number
  remaining: CostPool
  /** Tokens matched to buys on the disposal day. */
  sameDayTokens: number
  /** Tokens matched to buys in the 30 days after the disposal. */
  bedAndBreakfastTokens: number
  /** Tokens matched to the Section 104 pool. */
  poolTokens: number
  warnings: string[]
}

/**
 * HMRC order for one disposal (CRYPTO22250): same-day acquisitions, then acquisitions in the
 * following 30 days, then the Section 104 pool. Same-day buys are pooled together. Later buys
 * are taken in date order. A buy before the sale day stays in the Section 104 pool the caller passes in.
 */
export function matchShares(input: {
  pool: CostPool
  tokensSold: number
  proceedsGbp: number
  saleAt: string
  acquisitions?: Acquisition[]
}): ShareMatch {
  const sell = Math.max(0, input.tokensSold)
  const lots = (input.acquisitions ?? []).filter((lot) => lot.tokens > 0 && lot.costGbp >= 0)
  const sameDay = lots.filter((lot) => daysAfterSale(input.saleAt, lot.at) === 0)
  const nextThirty = lots
    .filter((lot) => {
      const days = daysAfterSale(input.saleAt, lot.at)
      return days !== null && days >= 1 && days <= 30
    })
    .sort((a, b) => a.at.localeCompare(b.at))

  let left = sell
  let cost = 0
  const take = (tokens: number, costGbp: number) => {
    const used = Math.min(left, tokens)
    if (used <= 0) return 0
    cost += tokens > 0 ? (costGbp * used) / tokens : 0
    left -= used
    return used
  }

  const sameDayTokens = sameDay.reduce((sum, lot) => sum + take(lot.tokens, lot.costGbp), 0)
  const bedAndBreakfastTokens = nextThirty.reduce((sum, lot) => sum + take(lot.tokens, lot.costGbp), 0)
  const poolSold = Math.min(left, Math.max(0, input.pool.tokens))
  const poolCost = input.pool.tokens > 0 ? (input.pool.costGbp * poolSold) / input.pool.tokens : 0
  cost += poolCost
  left -= poolSold
  const matchedTokens = sell - left
  const proceeds = sell > 0 ? (input.proceedsGbp * matchedTokens) / sell : 0
  const warnings: string[] = []
  if (sameDayTokens > 0) {
    warnings.push("Same-day rule: tokens bought on the sale day were matched to this disposal before the Section 104 pool.")
  }
  if (bedAndBreakfastTokens > 0) {
    warnings.push("30-day rule: tokens bought in the 30 days after the sale were matched to this disposal before the Section 104 pool.")
  } else {
    warnings.push(bedAndBreakfastWarning())
  }
  return {
    gainGbp: proceeds - cost,
    costGbp: cost,
    remaining: {
      tokens: Math.max(0, input.pool.tokens - poolSold),
      costGbp: Math.max(0, input.pool.costGbp - poolCost),
    },
    sameDayTokens,
    bedAndBreakfastTokens,
    poolTokens: poolSold,
    warnings,
  }
}

export function estimateCgt(input: {
  proceedsGbp: number
  pool: CostPool
  tokensSold: number
  /**
   * Net gains already realised this tax year. Negative means current-year losses so far.
   * Those losses reduce this gain before the annual exempt amount. They are not floored to zero.
   */
  gainsAlreadyGbp: number
  /** Taxable income after the Personal Allowance. Used only when rate is "basic" so the unused basic band can be applied. */
  taxableIncomeGbp: number
  rate: "basic" | "higher"
  warnings?: string[]
  /** Known buys. Same-day and the next 30 days are matched before the pool. Omit when none are known. */
  acquisitions?: Acquisition[]
  /** Disposal time. Defaults to now. Needed to place same-day and 30-day buys. */
  saleAt?: string
}): CgtEstimate {
  const saleAt = input.saleAt ?? new Date().toISOString()
  const matched = matchShares({
    pool: input.pool,
    tokensSold: input.tokensSold,
    proceedsGbp: input.proceedsGbp,
    saleAt,
    acquisitions: input.acquisitions,
  })
  const { gainGbp, costGbp } = matched
  // Current-year losses (a negative gainsAlreadyGbp) offset this gain before the £3,000 exempt amount.
  const priorLoss = Math.max(0, -input.gainsAlreadyGbp)
  const priorGain = Math.max(0, input.gainsAlreadyGbp)
  const gainAfterLoss = gainGbp > 0 ? Math.max(0, gainGbp - priorLoss) : gainGbp
  const allowanceLeft = Math.max(0, CGT.annualExemptGbp - Math.min(CGT.annualExemptGbp, priorGain))
  const taxable = gainAfterLoss > 0 ? Math.max(0, gainAfterLoss - allowanceLeft) : 0
  let basicSlice = 0
  let higherSlice = 0
  let rate: CgtEstimate["rate"] = input.rate
  if (input.rate === "higher") {
    higherSlice = taxable
  } else {
    const room = Math.max(0, CGT.basicBandGbp - Math.max(0, input.taxableIncomeGbp))
    basicSlice = Math.min(taxable, room)
    higherSlice = Math.max(0, taxable - basicSlice)
    rate = higherSlice > 0 && basicSlice > 0 ? "split" : higherSlice > 0 ? "higher" : "basic"
  }
  const tax = basicSlice * CGT.basicRate + higherSlice * CGT.higherRate
  const fractionUnderAllowance = gainAfterLoss <= 0 ? 1 : allowanceLeft >= gainAfterLoss ? 1 : allowanceLeft <= 0 ? 0 : allowanceLeft / gainAfterLoss
  const warnings = [...matched.warnings, ...(input.warnings ?? [])]
  return {
    proceedsGbp: input.proceedsGbp,
    costGbp,
    gainGbp,
    allowanceLeftGbp: allowanceLeft,
    taxableGbp: taxable,
    taxGbp: tax,
    fractionUnderAllowance,
    rate,
    basicSliceGbp: basicSlice,
    higherSliceGbp: higherSlice,
    warnings,
  }
}

export function allowanceSentence(estimate: CgtEstimate): string {
  const pct = Math.round(estimate.fractionUnderAllowance * 100)
  if (estimate.gainGbp <= 0) return "This slice is a loss or flat. It does not use the annual allowance."
  if (pct >= 100) return "The whole sale stays inside the allowance you have left."
  if (pct <= 0) return "The allowance for this year is already used. The taxable gain is the whole gain."
  return `Selling ${pct}% of this size keeps the gain inside the allowance you have left.`
}
