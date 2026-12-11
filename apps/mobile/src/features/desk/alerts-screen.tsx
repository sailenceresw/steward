import { useQuery } from '@tanstack/react-query'
import { useFocusEffect, useRouter } from 'expo-router'
import { useCallback, useEffect, useState } from 'react'
import { ActivityIndicator, Text, View } from 'react-native'
import { fetchAlerts, registerDevice } from '@/features/desk/api'
import { checkWatchAlerts, notifyServerAlerts, type WatchNotice } from '@/features/desk/background-watch'
import { price, when } from '@/features/desk/format'
import { readAlerts, rememberAlertWallet } from '@/features/desk/local-store'
import { ensureNotificationPermission, pushToken } from '@/features/desk/notify'
import { Attribution, DeskButton, ModeBanner } from '@/features/desk/ui'
import { useDesk } from '@/features/desk/use-desk'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'

export function AlertsScreen() {
  const desk = useDesk()
  const router = useRouter()
  const [rules, setRules] = useState(readAlerts)
  const [checking, setChecking] = useState(false)
  const [fired, setFired] = useState<WatchNotice[]>([])
  const [checkNote, setCheckNote] = useState<string | null>(null)
  const alerts = useQuery({
    enabled: !!desk.account,
    queryFn: () => fetchAlerts(desk.apiUrl, desk.account!.address),
    queryKey: ['alerts', desk.apiUrl, desk.account?.address],
    refetchInterval: 20_000,
  })

  useEffect(() => {
    if (!desk.account) return
    rememberAlertWallet(desk.account.address)
    let stop = false
    void (async () => {
      const allowed = await ensureNotificationPermission()
      if (!allowed || stop) return
      const token = await pushToken()
      if (token) await registerDevice(desk.apiUrl, desk.account!.address, token).catch(() => undefined)
    })()
    return () => {
      stop = true
    }
  }, [desk.account, desk.apiUrl])

  useFocusEffect(useCallback(() => {
    setRules(readAlerts())
  }, []))

  async function checkNow() {
    setChecking(true)
    setCheckNote(null)
    try {
      const allowed = await ensureNotificationPermission()
      const next = await checkWatchAlerts({ force: true })
      setFired(next)
      setCheckNote(
        next.length
          ? allowed
            ? 'The phone should buzz. The note below is the same text as the notification. A tap opens the sell screen and does not sign.'
            : 'Notifications are off, so the reason is only on this screen. A tap would open the sell screen and would not sign.'
          : 'No price or liquidity rule is met right now.',
      )
    } catch (err) {
      setCheckNote(err instanceof Error ? err.message : 'The check did not finish')
    } finally {
      setChecking(false)
    }
  }

  // The same seen list as the background check, so one alert buzzes once.
  useEffect(() => {
    if (alerts.data) void notifyServerAlerts(alerts.data.alerts)
  }, [alerts.data])

  return (
    <ShellUiPage contentContainerClassName="pb-8">
      <View className="gap-2">
        <Text className="text-3xl font-bold text-[#EEF2FA]">Alerts</Text>
        <Text className="text-base leading-6 text-[#8D9BB5]">Steward buzzes when a tranche is due to sign, when a check blocks one, and when a price or pool rule below is hit. A due alert has a Sign exit action: one tap opens that tranche and asks the wallet to sign.</Text>
      </View>
      <ModeBanner label="HOW ALERTS ARRIVE" note="Each tranche buzz is scheduled on this phone when you arm the plan, so it arrives on time even if the server is asleep. The server checks for due or blocked tranches every 30 seconds. Price and pool rules run on this phone about every 15 minutes, or a little later if Android delays it. A draining pool is explained in the notification, and again here." />
      <DeskButton disabled={checking || rules.length === 0} label={checking ? 'Checking…' : 'Check watch alerts now'} onPress={() => void checkNow()} />
      {checkNote ? <Text className="text-sm leading-5 text-[#EEF2FA]">{checkNote}</Text> : null}
      {fired.map((notice) => (
        <View key={`${notice.mint}-fired`} className="gap-2 rounded-2xl bg-[#131C2E] px-4 py-3">
          <Text className="text-xs font-bold text-[#5B9BFF]">WHY</Text>
          <Text className="text-base font-semibold text-[#EEF2FA]">{notice.title}</Text>
          <Text className="text-sm leading-5 text-[#EEF2FA]">{notice.body}</Text>
        </View>
      ))}
      {rules.map((rule) => (
        <View key={rule.mint} className="gap-2 rounded-2xl bg-[#131C2E] px-4 py-3">
          <Text className="text-xs font-bold text-[#5B9BFF]">ON THIS PHONE</Text>
          <Text className="text-base font-semibold text-[#EEF2FA]">{rule.symbol}</Text>
          <Text className="text-sm leading-5 text-[#EEF2FA]">
            {[
              rule.aboveUsd ? `above ${price(rule.aboveUsd)}` : null,
              rule.belowUsd ? `below ${price(rule.belowUsd)}` : null,
              rule.liquidityDropPct ? `pool drain ${rule.liquidityDropPct}%` : null,
            ].filter(Boolean).join(' · ') || 'No threshold'}
          </Text>
          <DeskButton label="Why it might be dumping" onPress={() => router.push({ pathname: '/token/[mint]', params: { mint: rule.mint } })} tone="onDark" />
          <DeskButton
            label="Open sell"
            onPress={() => router.push({ pathname: '/sell/[mint]', params: { mint: rule.mint, symbol: rule.symbol, tokens: rule.sizeTokens ? String(rule.sizeTokens) : '' } })}
            tone="onDark"
          />
        </View>
      ))}
      {!desk.account ? <Text className="text-base text-[#EEF2FA]">Connect a wallet to see exit alerts from the proxy. Phone rules above do not need one.</Text> : null}
      {alerts.isLoading ? <ActivityIndicator color="#5B9BFF" /> : null}
      {alerts.error ? <Text className="text-sm text-[#F87171]">{alerts.error.message}</Text> : null}
      {alerts.data?.alerts.length === 0 ? <Text className="text-base text-[#8D9BB5]">Nothing due or blocked yet.</Text> : null}
      {alerts.data?.alerts.map((alert) => (
        <View key={alert.id} className="gap-1 rounded-2xl bg-[#131C2E] px-4 py-3">
          <Text className="text-xs font-bold text-[#5B9BFF]">{alert.kind === 'blocked' ? 'BLOCKED' : alert.kind === 'fired' ? 'FIRED' : 'DUE'}</Text>
          <Text className="text-base font-semibold text-[#EEF2FA]">{alert.title}</Text>
          <Text className="text-sm leading-5 text-[#EEF2FA]">{alert.body}</Text>
          <Text className="text-xs text-[#8D9BB5]">{when(alert.createdAt)}</Text>
        </View>
      ))}
      <Attribution />
    </ShellUiPage>
  )
}
