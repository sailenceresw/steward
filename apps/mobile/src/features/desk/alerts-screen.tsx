import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { ActivityIndicator, Text, View } from 'react-native'
import { fetchAlerts, registerDevice } from '@/features/desk/api'
import { when } from '@/features/desk/format'
import { ensureNotificationPermission, pushToken, scheduleTrancheNotification } from '@/features/desk/notify'
import { Attribution, ModeBanner } from '@/features/desk/ui'
import { useDesk } from '@/features/desk/use-desk'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'

export function AlertsScreen() {
  const desk = useDesk()
  const alerts = useQuery({
    enabled: !!desk.account,
    queryFn: () => fetchAlerts(desk.apiUrl, desk.account!.address),
    queryKey: ['alerts', desk.apiUrl, desk.account?.address],
    refetchInterval: 20_000,
  })

  useEffect(() => {
    if (!desk.account) return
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

  const seen = useRef(new Set<string>())
  useEffect(() => {
    for (const alert of alerts.data?.alerts ?? []) {
      if (seen.current.has(alert.id)) continue
      seen.current.add(alert.id)
      if (Date.now() - Date.parse(alert.createdAt) < 120_000) {
        void scheduleTrancheNotification(alert.title, alert.body, new Date().toISOString(), alert.runId, alert.kind === 'due')
      }
    }
  }, [alerts.data])

  return (
    <ShellUiPage contentContainerClassName="pb-8">
      <View className="gap-2">
        <Text className="text-3xl font-bold text-[#1C1916] dark:text-[#F4EFE6]">Alerts</Text>
        <Text className="text-base leading-6 text-[#6F6558] dark:text-[#A39888]">The proxy polls for a due or blocked tranche. CoinGecko webhooks are a paid add-on, so they are not used. A due alert has a Sign exit action: one tap opens that tranche and asks the wallet to sign.</Text>
      </View>
      <ModeBanner label="BACKEND POLL · NO COINGECKO WEBHOOK" />
      {!desk.account ? <Text className="text-base text-[#1C1916] dark:text-[#F4EFE6]">Connect a wallet to see its alerts.</Text> : null}
      {alerts.isLoading ? <ActivityIndicator color="#E8A54B" /> : null}
      {alerts.error ? <Text className="text-sm text-[#E07A5F]">{alerts.error.message}</Text> : null}
      {alerts.data?.alerts.length === 0 ? <Text className="text-base text-[#6F6558] dark:text-[#A39888]">Nothing due or blocked yet.</Text> : null}
      {alerts.data?.alerts.map((alert) => (
        <View key={alert.id} className="gap-1 rounded-2xl bg-[#1C1916] px-4 py-3">
          <Text className="text-xs font-bold text-[#E8A54B]">{alert.kind === 'blocked' ? 'BLOCKED' : 'DUE'}</Text>
          <Text className="text-base font-semibold text-[#F4EFE6]">{alert.title}</Text>
          <Text className="text-sm leading-5 text-[#F4EFE6]">{alert.body}</Text>
          <Text className="text-xs text-[#A39888]">{when(alert.createdAt)}</Text>
        </View>
      ))}
      <Attribution />
    </ShellUiPage>
  )
}
