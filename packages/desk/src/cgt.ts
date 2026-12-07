/**
 * UK Capital Gains Tax preview for a crypto disposal.
 * Figures checked against GOV.UK on 7 Dec 2026:
 * - Annual exempt amount £3,000 for 2024/25, 2025/26 and 2026/27
 *   (https://www.gov.uk/guidance/capital-gains-tax-rates-and-allowances, updated 13 Apr 2026).
 * - Individual rates 18% and 24% from 30 Oct 2024, and still from 6 Apr 2026
 *   (https://www.gov.uk/capital-gains-tax/rates).
 * - Basic rate band £37,700 in the 2026/27 worked example on that page.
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

export function estimateCgt(input: {
  proceedsGbp: number
  pool: CostPool
  tokensSold: number
  /** Gains already realised this tax year, after losses. Negative means a loss carried into the year. */
  gainsAlreadyGbp: number
  /** Taxable income after the Personal Allowance. Used only when rate is "basic" so the unused basic band can be applied. */
  taxableIncomeGbp: number
  rate: "basic" | "higher"
  warnings?: string[]
}): CgtEstimate {
  const { gainGbp, costGbp } = disposeFromPool(input.pool, input.tokensSold, input.proceedsGbp)
  const allowanceLeft = Math.max(0, CGT.annualExemptGbp - Math.max(0, input.gainsAlreadyGbp))
  const taxable = gainGbp > 0 ? Math.max(0, gainGbp - allowanceLeft) : 0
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
  const fractionUnderAllowance = gainGbp <= 0 ? 1 : allowanceLeft >= gainGbp ? 1 : allowanceLeft <= 0 ? 0 : allowanceLeft / gainGbp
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
    warnings: input.warnings ?? [],
  }
}

export function allowanceSentence(estimate: CgtEstimate): string {
  const pct = Math.round(estimate.fractionUnderAllowance * 100)
  if (estimate.gainGbp <= 0) return "This slice is a loss or flat. It does not use the annual allowance."
  if (pct >= 100) return "The whole sale stays inside the allowance you have left."
  if (pct <= 0) return "The allowance for this year is already used. The taxable gain is the whole gain."
  return `Selling ${pct}% of this size keeps the gain inside the allowance you have left.`
}
