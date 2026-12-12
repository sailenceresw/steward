#!/usr/bin/env node
// Copies the run over every Solana token (apps/web/data/results-all.json, written by
// `pnpm results:all`) into the app, so the Backtest tab works offline and shows the same
// numbers. release-apk.sh runs this before each build; the output is committed too, so a
// dev build works without it. Rows are written as short arrays to keep the bundle small.
const fs = require('fs')
const path = require('path')

const src = path.resolve(__dirname, '../../web/data/results-all.json')
const out = path.resolve(__dirname, '../src/features/desk/data/backtest-all.json')

/** Two tokens closer than this, in percent of the bag, count as close. Same as the web results. */
const CLOSE_PCT = 1
const BANDS = ['<$1M', '$1M-$5M', '$5M-$20M', '$20M-$50M', '$50M+', 'unknown']

const median = (xs) => {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}
const round = (v, dp) => (v === null || v === undefined ? null : Math.round(v * 10 ** dp) / 10 ** dp)

function stats(rows) {
  const crushed = rows.filter((r) => r.oneSwapKeptPct < 50).length
  return {
    tested: rows.length,
    crushed,
    medianOneSwapPct: round(median(rows.map((r) => r.oneSwapExitCostPct)), 1),
    medianPlanPct: round(median(rows.map((r) => r.planExitCostPct).filter((v) => v !== null)), 2),
    medianPlanSoldPct: round(median(rows.map((r) => r.planSoldPct)), 0),
  }
}

if (!fs.existsSync(src)) {
  console.log(`No ${path.relative(process.cwd(), src)}; keeping the committed backtest data`)
  process.exit(0)
}
const data = JSON.parse(fs.readFileSync(src, 'utf8'))
const rows = data.rows
const screenSkips = data.skipped.filter((s) => s.step === 'screen').length
const backtestSkips = data.skipped.length - screenSkips
const reasons = {}
for (const s of data.skipped) reasons[s.reason] = (reasons[s.reason] ?? 0) + 1

// Each strategy's value at the deadline, with anything unsold at the pool price then.
const gapPct = (r) => ((1 + r.planVsSellAllBps / 10_000) / (1 + r.naiveVsSellAllBps / 10_000) - 1) * 100

const result = {
  generatedAt: data.generatedAt,
  params: data.params,
  counts: {
    listed: data.summary.listed,
    screenedOut: screenSkips,
    backtestSkipped: backtestSkips,
    notRun: data.summary.notRun,
    tested: rows.length,
  },
  // The run goes from the largest market cap down, so this is how far it has reached.
  smallestCapUsd: rows.reduce((min, r) => (r.marketCapUsd > 0 && r.marketCapUsd < min ? r.marketCapUsd : min), Infinity),
  skippedByReason: Object.entries(reasons).sort((a, b) => b[1] - a[1]),
  overall: {
    ...stats(rows),
    // The most the plan paid on what it sold, over every token, and how many bags it sold in full.
    maxPlanPct: round(rows.reduce((max, r) => Math.max(max, r.planExitCostPct ?? 0), 0), 1),
    soldAll: rows.filter((r) => r.planSoldPct >= 99.5).length,
    vsSlices: {
      planAhead: rows.filter((r) => gapPct(r) >= CLOSE_PCT).length,
      slicesAhead: rows.filter((r) => gapPct(r) <= -CLOSE_PCT).length,
      close: rows.filter((r) => Math.abs(gapPct(r)) < CLOSE_PCT).length,
    },
  },
  bands: BANDS.map((band) => ({ band, ...stats(rows.filter((r) => r.band === band)) })).filter((b) => b.tested > 0),
  // [symbol, mint, band, one swap Exit cost %, plan Exit cost % or null, plan sold %, 1 when Jupiter quoted the full size]
  rows: rows.map((r) => [
    r.symbol,
    r.mint,
    r.band,
    round(r.oneSwapExitCostPct, 2),
    round(r.planExitCostPct, 2),
    round(r.planSoldPct, 0),
    r.oneSwapQuoted ? 1 : 0,
  ]),
}

fs.mkdirSync(path.dirname(out), { recursive: true })
fs.writeFileSync(out, JSON.stringify(result) + '\n')
const o = result.overall
console.log(`Backtest: ${o.crushed} of ${o.tested} tokens lost over half in one swap (${result.counts.listed} listed)`)
