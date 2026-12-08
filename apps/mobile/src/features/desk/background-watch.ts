import { evaluateAlert, explainDump } from '@steward-pocket/desk'
import { AppState } from 'react-native'
import { fetchWatch } from '@/features/desk/api'
import { markChecked, readAlerts, readApiUrl, readCheckedAt, readWatch } from '@/features/desk/local-store'
import { notifyWatch } from '@/features/desk/notify'

const TASK = 'steward-watch'
const MIN_MS = 15 * 60_000
let running = false

export type WatchNotice = { mint: string; symbol: string; title: string; body: string }

/** One pass against the proxy. Background runs wait 15 minutes. A saved alert can force one pass; the proxy cache still limits CoinGecko. */
export async function checkWatchAlerts(options?: { force?: boolean }): Promise<WatchNotice[]> {
  if (running) return []
  if (!options?.force && Date.now() - readCheckedAt() < MIN_MS) return []
  const items = readWatch()
  if (!items.length) return []
  running = true
  const fired: WatchNotice[] = []
  try {
    const { rows } = await fetchWatch(
      readApiUrl(),
      items.map((item) => item.mint),
    )
    markChecked()
    for (const row of rows) {
      const rule = readAlerts().find((alert) => alert.mint === row.mint)
      if (!rule) continue
      const hits = evaluateAlert(
        {
          aboveUsd: rule.aboveUsd,
          belowUsd: rule.belowUsd,
          liquidityDropPct: rule.liquidityDropPct,
          baselineReserveUsd: rule.baselineReserveUsd,
        },
        { priceUsd: row.priceUsd, reserveUsd: row.reserveUsd, lpRemovedPct: row.lpRemovedPct },
      )
      if (!hits.length) continue
      const dump = explainDump({
        holderSharePct: null,
        largestTradeUsd: null,
        lpRemovedPct: row.lpRemovedPct,
        priceChange1hPct: row.change1hPct,
        priceChange24hPct: row.change24hPct,
        reserveUsd: row.reserveUsd,
        volumeH1Usd: row.volumeH1Usd,
        volumeH24Usd: row.volumeH24Usd,
      })
      const why = dump.headline.startsWith('Nothing')
        ? hits.map((hit) => hit.detail).join(' ')
        : `${dump.headline} ${dump.reasons.map((reason) => reason.evidence).join(' ')}`
      const title = `${row.symbol} alert`
      fired.push({ mint: row.mint, symbol: row.symbol, title, body: why })
      await notifyWatch(title, why, row.mint, rule.sizeTokens)
    }
  } finally {
    running = false
  }
  return fired
}

try {
  // The native module is present only after a build that includes expo-task-manager.
  // A dev client from before that install keeps working: opening the app still checks.
  const TaskManager = require('expo-task-manager') as typeof import('expo-task-manager')
  const BackgroundFetch = require('expo-background-fetch') as typeof import('expo-background-fetch')
  if (!TaskManager.isTaskDefined(TASK)) {
    TaskManager.defineTask(TASK, async () => {
      try {
        await checkWatchAlerts()
        return BackgroundFetch.BackgroundFetchResult.NewData
      } catch {
        return BackgroundFetch.BackgroundFetchResult.Failed
      }
    })
  }
  void BackgroundFetch.registerTaskAsync(TASK, {
    minimumInterval: 15 * 60,
    startOnBoot: true,
    stopOnTerminate: false,
  }).catch(() => undefined)
} catch {
  // Native module is not in this binary.
}

AppState.addEventListener('change', (state) => {
  if (state === 'active') void checkWatchAlerts()
})
