import { ImpactCurve } from "./impact";
import { usdText } from "./text";

/** Higher means a harder exit. Built only from numbers the desk already has. */
export function riskScore(input: {
  haircutBps: number | null
  reserveUsd: number | null
  lpRemovedPct: number | null
  holderFlagged: boolean
}): { score: number; label: "calm" | "watch" | "hot" } {
  let score = 0
  if (input.haircutBps !== null && input.haircutBps > 0) score += Math.min(40, input.haircutBps / 125)
  if (input.reserveUsd === null) score += 15
  else if (input.reserveUsd < 10_000) score += 25
  else if (input.reserveUsd < 50_000) score += 10
  if (input.lpRemovedPct !== null && input.lpRemovedPct >= 15) score += 25
  else if (input.lpRemovedPct !== null && input.lpRemovedPct >= 5) score += 10
  if (input.holderFlagged) score += 10
  score = Math.max(0, Math.min(100, Math.round(score)))
  const label = score >= 60 ? "hot" : score >= 30 ? "watch" : "calm"
  return { score, label }
}

export type AlertRule = {
  aboveUsd?: number | null
  belowUsd?: number | null
  /** Fire when current pool reserve is this percent under the baseline. */
  liquidityDropPct?: number | null
  baselineReserveUsd?: number | null
}

export type AlertHit = { kind: "above" | "below" | "liquidity"; detail: string }

/** Deterministic. A missing price or reserve never counts as a hit. An LP-removal percent can. */
export function evaluateAlert(
  rule: AlertRule,
  now: { priceUsd: number | null; reserveUsd: number | null; lpRemovedPct?: number | null },
): AlertHit[] {
  const hits: AlertHit[] = []
  if (now.priceUsd !== null && now.priceUsd > 0 && rule.aboveUsd && now.priceUsd >= rule.aboveUsd) {
    hits.push({ kind: "above", detail: `Price ${usdText(now.priceUsd)} is at or above ${usdText(rule.aboveUsd)}` })
  }
  if (now.priceUsd !== null && now.priceUsd > 0 && rule.belowUsd && now.priceUsd <= rule.belowUsd) {
    hits.push({ kind: "below", detail: `Price ${usdText(now.priceUsd)} is at or below ${usdText(rule.belowUsd)}` })
  }
  if (rule.liquidityDropPct && rule.liquidityDropPct > 0) {
    const bits: string[] = []
    if (rule.baselineReserveUsd && rule.baselineReserveUsd > 0 && now.reserveUsd !== null && now.reserveUsd >= 0) {
      const drop = (100 * (rule.baselineReserveUsd - now.reserveUsd)) / rule.baselineReserveUsd
      if (drop >= rule.liquidityDropPct) {
        bits.push(`Pool reserve fell ${drop.toFixed(1)}% from ${usdText(rule.baselineReserveUsd)} to ${usdText(now.reserveUsd)}`)
      }
    }
    if (now.lpRemovedPct !== null && now.lpRemovedPct !== undefined && now.lpRemovedPct >= rule.liquidityDropPct) {
      bits.push(`Liquidity events removed ${now.lpRemovedPct.toFixed(1)}% of pool depth, net of adds, in the last hour`)
    }
    if (bits.length) hits.push({ kind: "liquidity", detail: bits.join(". ") })
  }
  return hits
}

export type SellChunk = { index: number; tokens: number; targetPriceUsd: number | null }

/** Equal token sizes. The last chunk absorbs the rounding remainder. */
export function splitTokens(total: number, parts: number): number[] {
  const n = Math.max(1, Math.min(5, Math.round(parts)))
  if (!(total > 0)) return Array.from({ length: n }, () => 0)
  const each = total / n
  const chunks = Array.from({ length: n }, () => each)
  const drift = total - chunks.reduce((a, b) => a + b, 0)
  chunks[n - 1] = (chunks[n - 1] ?? 0) + drift
  return chunks
}

/** Price targets stepping down by `stepPct` of the start price. Size splits stay equal. */
export function priceLadder(total: number, parts: number, startPriceUsd: number, stepPct: number): SellChunk[] {
  const sizes = splitTokens(total, parts)
  const step = Number.isFinite(stepPct) ? stepPct : 0
  return sizes.map((tokens, index) => ({
    index,
    tokens,
    targetPriceUsd: startPriceUsd > 0 ? startPriceUsd * (1 - (step / 100) * index) : null,
  }))
}

export type LadderCompare = {
  singleOutUsd: number
  /** Sum of chunks sold back to back on one constant-product pool. Equals the one-sale figure when nothing refills the pool. */
  chunkOutUsd: number
  /** chunkOutUsd minus the one sale. About zero with no gap. Not a saving you are owed. */
  savedUsd: number
  /**
   * One chunk priced on the original pool, multiplied by the number of chunks.
   * That is what a fresh quote each time would show. It counts only if the pool refills first.
   */
  refillRepeatUsd: number
  chunks: Array<{ index: number; tokens: number; outUsd: number; impactBps: number; targetPriceUsd: number | null }>
}

/** Constant-product sell. Token reserve grows, the USD side pays the seller. Path-independent with no fee and no refill. */
export function constantProductSell(reserveTokens: number, reserveQuoteUsd: number, tokensIn: number): { outUsd: number; reserveTokens: number; reserveQuoteUsd: number } {
  if (!(tokensIn > 0) || !(reserveTokens > 0) || !(reserveQuoteUsd > 0)) {
    return { outUsd: 0, reserveTokens, reserveQuoteUsd }
  }
  const outUsd = (reserveQuoteUsd * tokensIn) / (reserveTokens + tokensIn)
  return { outUsd, reserveTokens: reserveTokens + tokensIn, reserveQuoteUsd: reserveQuoteUsd - outUsd }
}

/**
 * Several chunks against one pool.
 * With no time gap the pool is not refilled, so the chunks clear the same as one sale.
 * A gap of at least 60 minutes restores 25% of the reserve move before the next chunk.
 * That is a conservative stand-in for arbitrage, not a Jupiter quote. It never restores the whole move.
 */
export function compareLadder(input: {
  priceUsd: number
  reserveUsd: number
  chunks: SellChunk[]
  /** Minutes between chunks. 0 means back to back. */
  gapMinutes?: number
}): LadderCompare {
  const price = input.priceUsd
  const reserveUsd = input.reserveUsd
  const originTokens = price > 0 ? reserveUsd / 2 / price : 0
  const originQuote = reserveUsd / 2
  const refill = (input.gapMinutes ?? 0) >= 60 ? 0.25 : 0
  let reserveTokens = originTokens
  let reserveQuote = originQuote
  const rows = input.chunks.map((chunk, index) => {
    if (index > 0 && refill > 0) {
      reserveTokens += (originTokens - reserveTokens) * refill
      reserveQuote += (originQuote - reserveQuote) * refill
    }
    const spot = reserveTokens > 0 ? reserveQuote / reserveTokens : price
    const sold = constantProductSell(reserveTokens, reserveQuote, chunk.tokens)
    reserveTokens = sold.reserveTokens
    reserveQuote = sold.reserveQuoteUsd
    const avg = chunk.tokens > 0 ? sold.outUsd / chunk.tokens : 0
    const impactBps = spot > 0 ? Math.max(0, 10_000 * (1 - avg / spot)) : 0
    return {
      index: chunk.index,
      tokens: chunk.tokens,
      outUsd: sold.outUsd,
      impactBps,
      targetPriceUsd: chunk.targetPriceUsd,
    }
  })
  const chunkOutUsd = rows.reduce((sum, row) => sum + row.outUsd, 0)
  const total = input.chunks.reduce((sum, chunk) => sum + chunk.tokens, 0)
  const singleOutUsd = constantProductSell(originTokens, originQuote, total).outUsd
  const first = input.chunks[0]
  const oneChunk = first ? constantProductSell(originTokens, originQuote, first.tokens).outUsd : 0
  const refillRepeatUsd = oneChunk * input.chunks.length
  return { singleOutUsd, chunkOutUsd, savedUsd: chunkOutUsd - singleOutUsd, refillRepeatUsd, chunks: rows }
}

export type DumpEvidence = {
  text: string
  evidence: string
}

export type DumpInput = {
  priceChange1hPct: number | null
  priceChange24hPct: number | null
  lpRemovedPct: number | null
  volumeH1Usd: number | null
  volumeH24Usd: number | null
  largestTradeUsd: number | null
  reserveUsd: number | null
  holderSharePct: number | null
}

/**
 * Plain-English reasons from numbers we actually have.
 * A null field is missing data and is never turned into a reason.
 */
export function explainDump(input: DumpInput): { headline: string; reasons: DumpEvidence[] } {
  const reasons: DumpEvidence[] = []
  if (input.lpRemovedPct !== null && input.lpRemovedPct >= 5) {
    reasons.push({
      text: input.lpRemovedPct >= 15 ? "The top pool is being drained." : "Liquidity has been leaving the top pool.",
      evidence: `${input.lpRemovedPct.toFixed(1)}% of pool depth was removed, net of adds, in the latest liquidity sample.`,
    })
  }
  if (input.priceChange1hPct !== null && input.priceChange1hPct <= -5) {
    reasons.push({
      text: "The price fell in the last hour.",
      evidence: `One-hour change ${input.priceChange1hPct.toFixed(1)}%.`,
    })
  } else if (input.priceChange24hPct !== null && input.priceChange24hPct <= -10) {
    reasons.push({
      text: "The price is down over the last day.",
      evidence: `24-hour change ${input.priceChange24hPct.toFixed(1)}%.`,
    })
  }
  if (input.volumeH1Usd !== null && input.volumeH24Usd !== null && input.volumeH24Usd > 0 && input.volumeH1Usd > input.volumeH24Usd * 0.35) {
    reasons.push({
      text: "Trading is bunched into the last hour.",
      evidence: `Last hour $${Math.round(input.volumeH1Usd).toLocaleString("en-US")} against 24-hour $${Math.round(input.volumeH24Usd).toLocaleString("en-US")}.`,
    })
  }
  if (input.largestTradeUsd !== null && input.reserveUsd !== null && input.reserveUsd > 0 && input.largestTradeUsd >= input.reserveUsd * 0.05) {
    reasons.push({
      text: "A single trade is large next to the pool.",
      evidence: `Largest recent trade $${Math.round(input.largestTradeUsd).toLocaleString("en-US")} against pool reserve $${Math.round(input.reserveUsd).toLocaleString("en-US")}.`,
    })
  }
  if (input.holderSharePct !== null && input.holderSharePct >= 40) {
    reasons.push({
      text: "A few wallets hold a large share outside the pool.",
      evidence: `Top holders outside the pool have ${input.holderSharePct.toFixed(1)}%.`,
    })
  }
  if (!reasons.length) {
    return {
      headline: "Nothing in the data we have explains a dump.",
      reasons: [{ text: "No liquidity pull, sharp drop, volume spike, large trade, or holder concentration crossed the thresholds.", evidence: "Missing fields were left out rather than guessed." }],
    }
  }
  return { headline: reasons[0]!.text, reasons }
}

/** SPL token-account fields the closer needs. Mint bytes are left to the caller. */
export function readTokenAccount(data: Uint8Array): { amountRaw: bigint; frozen: boolean; dataLength: number } | null {
  if (data.length < 165) return null
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  return { amountRaw: view.getBigUint64(64, true), frozen: data[108] === 2, dataLength: data.length }
}

export const DUST_USD = 0.05

export type DustClass = "empty" | "dust" | "valued" | "skip"

/** Decide whether a token account is safe to burn-and-close. Extensions and frozen accounts are skipped. */
export function classifyAccount(input: {
  amountRaw: bigint
  decimals: number
  priceUsd: number | null
  dataLength: number
  frozen: boolean
}): { kind: DustClass; valueUsd: number | null; reason: string } {
  if (input.frozen) return { kind: "skip", valueUsd: null, reason: "The account is frozen. A burn would fail." }
  if (input.dataLength > 165) {
    return { kind: "skip", valueUsd: null, reason: "Token-2022 extensions are on this account. Closing it can fail, so it is left alone." }
  }
  if (input.amountRaw === 0n) return { kind: "empty", valueUsd: 0, reason: "Empty account. Closing it returns the rent." }
  const decimals = Math.min(12, Math.max(0, input.decimals))
  const ui = Number(input.amountRaw) / 10 ** decimals
  if (input.priceUsd === null || !(input.priceUsd > 0)) {
    if (ui >= 1) return { kind: "valued", valueUsd: null, reason: "No market price, and the balance is at least 1 token. Confirm before burning it." }
    return { kind: "dust", valueUsd: null, reason: "No market price, and the balance is under 1 token." }
  }
  const value = ui * input.priceUsd
  if (value >= DUST_USD) return { kind: "valued", valueUsd: value, reason: `Worth about $${value.toFixed(4)}, above the $${DUST_USD} dust line.` }
  return { kind: "dust", valueUsd: value, reason: `Worth about $${value.toFixed(4)}, under the $${DUST_USD} dust line.` }
}
