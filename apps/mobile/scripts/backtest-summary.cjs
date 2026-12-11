#!/usr/bin/env node
// Copies the backtest headline from the web's results file into the app, so the
// phone shows the same numbers without a network call. release-apk.sh runs this
// before each build; the output is committed too, so a dev build works without it.
const fs = require('fs')
const path = require('path')

const src = path.resolve(__dirname, '../../web/data/results.json')
const out = path.resolve(__dirname, '../src/features/desk/data/backtest-summary.json')

const median = (xs) => {
  if (!xs.length) return 0
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

const data = JSON.parse(fs.readFileSync(src, 'utf8'))
const p = data.params
const keptPct = (usd) => (100 * usd) / p.positionUsd
const crushed = data.rows.filter((r) => keptPct(r.sellAll.totalUsd) < 50)
const count = (v) => (typeof v === 'number' ? v : v.value)

const summary = {
  generatedAt: data.generatedAt,
  positionUsd: p.positionUsd,
  startDaysAgo: p.startDaysAgo,
  deadlineHours: p.deadlineHours,
  maxImpactBps: p.maxImpactBps,
  maxParticipationPct: p.maxParticipationPct,
  tokens: data.rows.length,
  skipped: data.skipped.length,
  crushed: crushed.length,
  crushedMedianLossPct: Math.round(median(crushed.map((r) => 100 - keptPct(r.sellAll.totalUsd))) * 10) / 10,
  vsNaive: {
    stewardAhead: count(data.vsNaive.stewardAhead),
    naiveAhead: count(data.vsNaive.naiveAhead),
    close: count(data.vsNaive.close),
  },
}

fs.mkdirSync(path.dirname(out), { recursive: true })
fs.writeFileSync(out, JSON.stringify(summary, null, 2) + '\n')
console.log(`Backtest summary: ${summary.crushed} of ${summary.tokens} tokens lost over half in one swap`)
