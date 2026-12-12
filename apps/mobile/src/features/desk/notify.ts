import * as Notifications from 'expo-notifications'
import { AndroidImportance } from 'expo-notifications'
import { Platform } from 'react-native'

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
})

export const EXIT_CATEGORY = 'steward-exit'

export async function ensureNotificationPermission(): Promise<boolean> {
  await Notifications.setNotificationCategoryAsync(EXIT_CATEGORY, [
    {
      buttonTitle: 'Sign exit',
      identifier: 'sign-exit',
      options: { opensAppToForeground: true },
    },
  ])
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('tranches', {
      name: 'Exit tranches',
      importance: AndroidImportance.HIGH,
    })
  }
  const current = await Notifications.getPermissionsAsync()
  if (current.granted) return true
  const asked = await Notifications.requestPermissionsAsync()
  return asked.granted
}

/**
 * Whether a scheduled tranche buzzes on the minute. Without exact alarms Android batches the alarm and
 * the buzz can come up to an hour late. Before Android 12 every alarm is exact.
 */
export async function exactAlarmsAllowed(): Promise<boolean> {
  if (Platform.OS !== 'android') return true
  try {
    return (await Notifications.getExactAlarmPermissionsAsync()).granted
  } catch {
    return true
  }
}

/** Opens Android's "Alarms and reminders" page for Steward and resolves when the user comes back. */
export async function allowExactAlarms(): Promise<boolean> {
  try {
    return (await Notifications.requestExactAlarmPermissionsAsync()).granted
  } catch {
    return false
  }
}

/** Cancels the buzzes still scheduled for a run. */
export async function cancelRunBuzzes(runId: string) {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync()
  for (const item of scheduled) {
    const data = item.content.data as { runId?: string } | undefined
    if (data?.runId === runId) await Notifications.cancelScheduledNotificationAsync(item.identifier)
  }
}

/**
 * Schedules a run's pending tranche buzzes again, for example after exact alarms were allowed: alarms
 * set before keep the old, inexact timing. Removes this run's earlier tranche buzzes first.
 */
export async function rescheduleRun(run: { id: string; mode: 'judge' | 'live'; row: { symbol: string }; tranches: { index: number; at: string; status: string }[] }) {
  await cancelRunBuzzes(run.id)
  for (const tranche of run.tranches) {
    if (tranche.status !== 'pending' || Date.parse(tranche.at) <= Date.now()) continue
    await scheduleTrancheNotification(
      `${run.row.symbol} tranche ${tranche.index + 1}`,
      run.mode === 'judge' ? 'Paper tranche is due. Tap Sign exit. The wallet signs a devnet memo.' : 'Tranche is due. Tap Sign exit to sign the swap.',
      tranche.at,
      run.id,
      true,
      tranche.index,
    )
  }
}

/** Whether this phone lets Steward post notifications, without asking. */
export async function notificationsAllowed(): Promise<boolean> {
  try {
    return (await Notifications.getPermissionsAsync()).granted
  } catch {
    return false
  }
}

/**
 * Local notification for a tranche. Sign exit opens that tranche and starts the wallet prompt. With a
 * tranche index the tap opens that tranche; without one, the earliest tranche that is due.
 */
export async function scheduleTrancheNotification(title: string, body: string, at: string, runId?: string, autosign = true, trancheIndex?: number) {
  const content = {
    body,
    categoryIdentifier: EXIT_CATEGORY,
    data: runId ? { autosign, runId, ...(trancheIndex !== undefined ? { trancheIndex } : {}) } : {},
    sound: 'default' as const,
    title,
  }
  const when = new Date(at)
  if (Number.isNaN(when.getTime()) || when.getTime() <= Date.now() + 5_000) {
    await Notifications.scheduleNotificationAsync({ content, trigger: { channelId: 'tranches' } })
    return
  }
  await Notifications.scheduleNotificationAsync({
    content,
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, channelId: 'tranches', date: when },
  })
}

/** Price or liquidity alert. Tapping it opens the sell screen with the size filled in. Nothing is signed. */
export async function notifyWatch(title: string, body: string, mint: string, tokens: number | null) {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('watch', {
      name: 'Price and liquidity',
      importance: AndroidImportance.HIGH,
    })
  }
  await Notifications.scheduleNotificationAsync({
    content: {
      body,
      data: { mint, tokens: tokens ?? 0 },
      sound: 'default',
      title,
    },
    // A null trigger lands on Android's silent fallback channel. The watch channel is the one that can buzz.
    trigger: { channelId: 'watch' },
  })
}

export async function pushToken(): Promise<string | null> {
  try {
    const token = await Notifications.getExpoPushTokenAsync()
    return token.data
  } catch {
    return null
  }
}
