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

/** Local notification for a tranche. Sign exit opens that tranche and starts the wallet prompt. */
export async function scheduleTrancheNotification(title: string, body: string, at: string, runId?: string, autosign = true) {
  const content = {
    body,
    categoryIdentifier: EXIT_CATEGORY,
    data: runId ? { autosign, runId } : {},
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
