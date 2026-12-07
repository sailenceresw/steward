import { evaluateAlert } from '@steward-pocket/desk'
import { AppState } from 'react-native'
import { fetchWatch } from '@/features/desk/api'
import { markChecked, readAlerts, readApiUrl, readCheckedAt, readWatch } from '@/features/desk/local-store'
import { notifyWatch } from '@/features/desk/notify'

const TASK = 'steward-watch'
const MIN_MS = 15 * 60_000
let running = false

/** One pass against the proxy. The proxy caches CoinGecko for 15 minutes, and this refuses to run sooner than that. */
export async function checkWatchAlerts() {
  if (running) return
  if (Date.now() - readCheckedAt() < MIN_MS) return
  const items = readWatch()
  if (!items.length) return
  running = true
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
        { priceUsd: row.priceUsd, reserveUsd: row.reserveUsd },
      )
      if (!hits.length) continue
      await notifyWatch(`${row.symbol} alert`, hits.map((hit) => hit.detail).join(' '), row.mint, rule.sizeTokens)
    }
  } finally {
    running = false
  }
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
