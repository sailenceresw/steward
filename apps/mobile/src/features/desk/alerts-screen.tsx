import { useQuery } from '@tanstack/react-query'
import { useFocusEffect, useRouter } from 'expo-router'
import { useCallback, useEffect, useState } from 'react'
import { ActivityIndicator, Text, View } from 'react-native'
import { fetchAlerts, registerDevice } from '@/features/desk/api'
import { checkWatchAlerts, notifyServerAlerts, type WatchNotice } from '@/features/desk/background-watch'
import { price, when } from '@/features/desk/format'
import { readAlerts, rememberAlertWallet } from '@/features/desk/local-store'
import { ensureNotificationPermission, pushToken } from '@/features/desk/notify'
import { Attribution, DeskButton } from '@/features/desk/ui'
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
            ? 'Your phone should buzz now. Nothing is sold unless you sign it.'
            : 'Notifications are off, so this only shows here.'
          : 'None of your price alerts are hit right now.',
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

  const server = alerts.data?.alerts ?? []

  return (
    <ShellUiPage contentContainerClassName="pb-8" onRefresh={desk.account ? () => void alerts.refetch() : undefined} refreshing={false}>
      {alerts.isLoading ? <ActivityIndicator color="#5B9BFF" /> : null}
      {alerts.error ? <Text className="text-sm text-[#F87171]">{alerts.error.message}</Text> : null}
      {server.map((alert) => (
        <View key={alert.id} className="gap-1 rounded-2xl bg-[#131C2E] px-4 py-3">
          <Text className={`text-xs font-bold ${alert.kind === 'blocked' ? 'text-[#FBBF24]' : 'text-[#5B9BFF]'}`}>{alert.kind === 'blocked' ? 'BLOCKED' : alert.kind === 'fired' ? 'TRIGGER HIT' : 'DUE TO SIGN'}</Text>
          <Text className="text-base font-semibold text-[#EEF2FA]">{alert.title}</Text>
          <Text className="text-sm leading-5 text-[#EEF2FA]">{alert.body}</Text>
          <Text className="text-xs text-[#8D9BB5]">{when(alert.createdAt)}</Text>
        </View>
      ))}
      {server.length === 0 && !alerts.isLoading && !alerts.error ? (
        <View className="gap-2 rounded-2xl bg-[#131C2E] px-4 py-4">
          <Text className="text-lg font-bold text-[#EEF2FA]">Nothing needs you right now</Text>
          <Text className="text-sm leading-5 text-[#8D9BB5]">
            {desk.account
              ? 'Steward buzzes your phone when a sale is due to sign and when a safety check blocks one. Both show here too.'
              : 'Connect a wallet on Portfolio to see alerts for your exits. Price alerts work without one.'}
          </Text>
        </View>
      ) : null}
      <View className="gap-3">
        <Text className="text-xl font-bold text-[#EEF2FA]">Price alerts</Text>
        {rules.length === 0 ? (
          <>
            <Text className="text-sm leading-5 text-[#8D9BB5]">Get a buzz when a token hits your price or its pool drains. Set one on any token in your watchlist.</Text>
            <DeskButton label="Go to Watchlist" onPress={() => router.navigate('/watchlist')} tone="ghost" />
          </>
        ) : null}
        {fired.map((notice) => (
          <View key={`${notice.mint}-fired`} className="gap-1 rounded-2xl border border-[#2563EB] bg-[#131C2E] px-4 py-3">
            <Text className="text-base font-semibold text-[#EEF2FA]">{notice.title}</Text>
            <Text className="text-sm leading-5 text-[#EEF2FA]">{notice.body}</Text>
          </View>
        ))}
        {rules.map((rule) => (
          <View key={rule.mint} className="gap-3 rounded-2xl bg-[#131C2E] px-4 py-4">
            <View className="gap-1">
              <Text className="text-lg font-bold text-[#EEF2FA]">{rule.symbol}</Text>
              <Text className="text-sm leading-5 text-[#8D9BB5]">
                {[
                  rule.aboveUsd ? `Above ${price(rule.aboveUsd)}` : null,
                  rule.belowUsd ? `Below ${price(rule.belowUsd)}` : null,
                  rule.liquidityDropPct ? `Pool down ${rule.liquidityDropPct}%` : null,
                ].filter(Boolean).join(' · ') || 'No limit set'}
              </Text>
            </View>
            <View className="flex-row gap-2">
              <DeskButton
                compact
                label="Sell"
                onPress={() => router.push({ pathname: '/sell/[mint]', params: { mint: rule.mint, symbol: rule.symbol, tokens: rule.sizeTokens ? String(rule.sizeTokens) : '' } })}
              />
              <DeskButton compact label="Why is it moving?" onPress={() => router.push({ pathname: '/token/[mint]', params: { mint: rule.mint } })} tone="ghost" />
            </View>
          </View>
        ))}
        {rules.length ? <DeskButton disabled={checking} label={checking ? 'Checking…' : 'Check now'} onPress={() => void checkNow()} tone="ghost" /> : null}
        {checkNote ? <Text className="text-sm leading-5 text-[#EEF2FA]">{checkNote}</Text> : null}
      </View>
      <Text className="text-xs leading-5 text-[#8D9BB5]">
        Sale alerts are set on this phone when you arm a plan, so they arrive even if the server is asleep. Price alerts are checked about every 15 minutes; Android can delay them a little.
      </Text>
      <Attribution />
    </ShellUiPage>
  )
}
