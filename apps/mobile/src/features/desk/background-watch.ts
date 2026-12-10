import { evaluateAlert, explainDump } from '@steward-pocket/desk'
import { AppState } from 'react-native'
import { fetchAlerts, fetchWatch } from '@/features/desk/api'
import {
  markAlertsSeen,
  markChecked,
  readAlertWallet,
  readAlerts,
  readApiUrl,
  readCheckedAt,
  readSeenAlerts,
  readWatch,
} from '@/features/desk/local-store'
import { notifyWatch, scheduleTrancheNotification } from '@/features/desk/notify'

const TASK = 'steward-watch'
const MIN_MS = 15 * 60_000
let inflight: Promise<WatchNotice[]> | null = null

export type WatchNotice = { mint: string; symbol: string; title: string; body: string }

/** One pass against the proxy. Background runs wait 15 minutes. A saved alert can force one pass; the proxy cache still limits CoinGecko. */
export function checkWatchAlerts(options?: { force?: boolean }): Promise<WatchNotice[]> {
  // Share a pass already in flight. Saving an alert right after the notification
  // permission dialog closes used to lose the race to the AppState 'active' check
  // and get [] back, so the screen never showed why the alert fired.
  if (inflight) return inflight
  if (!options?.force && Date.now() - readCheckedAt() < MIN_MS) return Promise.resolve([])
  if (!readWatch().length) return Promise.resolve([])
  inflight = runCheck().finally(() => {
    inflight = null
  })
  return inflight
}

async function runCheck(): Promise<WatchNotice[]> {
  const items = readWatch()
  const fired: WatchNotice[] = []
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
  return fired
}

type ServerAlert = {
  id: string
  kind: 'due' | 'blocked' | 'fired'
  title: string
  body: string
  createdAt: string
  runId: string
}

/**
 * Shows each new server alert as a local notification with its run id, so a tap opens that run.
 * Remote push needs FCM on the build; this works without it. A due alert opens ready to sign, and
 * the wallet still asks before anything is sent. Alerts older than 30 minutes are only marked seen.
 */
export async function notifyServerAlerts(alerts: ServerAlert[], now = Date.now()): Promise<number> {
  const seen = new Set(readSeenAlerts())
  const fresh = alerts.filter((alert) => !seen.has(alert.id))
  let shown = 0
  for (const alert of fresh) {
    if (now - Date.parse(alert.createdAt) > 30 * 60_000) continue
    await scheduleTrancheNotification(
      alert.title,
      alert.body,
      new Date(now).toISOString(),
      alert.runId,
      alert.kind === 'due',
    ).catch(() => undefined)
    shown++
  }
  markAlertsSeen(fresh.map((alert) => alert.id))
  return shown
}

let alertsInflight: Promise<number> | null = null

/** One read of the proxy's alerts for the wallet that armed an exit. No CoinGecko call. */
export function checkServerAlerts(): Promise<number> {
  const wallet = readAlertWallet()
  if (!wallet) return Promise.resolve(0)
  if (alertsInflight) return alertsInflight
  alertsInflight = fetchAlerts(readApiUrl(), wallet)
    .then((res) => notifyServerAlerts(res.alerts))
    .catch(() => 0)
    .finally(() => {
      alertsInflight = null
    })
  return alertsInflight
}

try {
  // The native module is present only after a build that includes expo-task-manager.
  // A dev client from before that install keeps working: opening the app still checks.
  const TaskManager = require('expo-task-manager') as typeof import('expo-task-manager')
  const BackgroundFetch = require('expo-background-fetch') as typeof import('expo-background-fetch')
  if (!TaskManager.isTaskDefined(TASK)) {
    TaskManager.defineTask(TASK, async () => {
      try {
        await checkServerAlerts()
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
  if (state === 'active') {
    void checkServerAlerts()
    void checkWatchAlerts()
  }
})

// While the app is open, read the alerts once a minute, so an armed exit that fires shows up
// without waiting for Android's background fetch.
setInterval(() => {
  if (AppState.currentState === 'active') void checkServerAlerts()
}, 60_000)
