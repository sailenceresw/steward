import { useQuery } from '@tanstack/react-query'
import { useFocusEffect, useRouter } from 'expo-router'
import { useCallback, useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import { fetchWatch } from '@/features/desk/api'
import { checkWatchAlerts } from '@/features/desk/background-watch'
import { mintFromScan, price } from '@/features/desk/format'
import { RiskBadges } from '@/features/desk/risk-badges'
import { pinWatch, readAlerts, readWatch, saveAlert, unpinWatch, type PriceAlert } from '@/features/desk/local-store'
import { ensureNotificationPermission } from '@/features/desk/notify'
import { Attribution, DeskButton, ModeBanner } from '@/features/desk/ui'
import { useDesk } from '@/features/desk/use-desk'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'

const FIELD = 'rounded-xl bg-[#0B1120] px-3 py-3 text-[#EEF2FA]'

/** Watchlist: the tokens you pinned, their prices and their alerts. */
export function WatchlistScreen() {
  const desk = useDesk()
  const router = useRouter()
  const [items, setItems] = useState(readWatch)
  const [mintText, setMintText] = useState('')
  const [note, setNote] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [above, setAbove] = useState('')
  const [below, setBelow] = useState('')
  const [drop, setDrop] = useState('')
  const [size, setSize] = useState('')
  const quotes = useQuery({
    enabled: items.length > 0,
    queryFn: () =>
      fetchWatch(
        desk.apiUrl,
        items.map((item) => item.mint),
      ),
    queryKey: ['watch', desk.apiUrl, items.map((item) => item.mint).join(',')],
    staleTime: 15 * 60_000,
  })

  // A star tapped on the Markets tab shows up here.
  useFocusEffect(useCallback(() => setItems(readWatch()), []))

  async function pullToRefresh() {
    setItems(readWatch())
    if (items.length) await quotes.refetch()
  }

  function add() {
    const mint = mintFromScan(mintText)
    if (!mint) {
      setNote('That is not a mint address.')
      return
    }
    pinWatch(mint, mint.slice(0, 4))
    setMintText('')
    setNote(null)
    setItems(readWatch())
  }

  async function saveRule(mint: string, symbol: string, reserve: number | null) {
    const allowed = await ensureNotificationPermission()
    const alert: PriceAlert = {
      aboveUsd: Number(above) > 0 ? Number(above) : null,
      baselineReserveUsd: reserve,
      belowUsd: Number(below) > 0 ? Number(below) : null,
      liquidityDropPct: Number(drop) > 0 ? Number(drop) : null,
      mint,
      sizeTokens: Number(size) > 0 ? Number(size) : null,
      symbol,
    }
    if (!alert.aboveUsd && !alert.belowUsd && !alert.liquidityDropPct) {
      setNote('Set a price or a liquidity drop before saving.')
      return
    }
    saveAlert(alert)
    setEditing(null)
    const fired = await checkWatchAlerts({ force: true }).catch(() => [])
    const why = fired.find((notice) => notice.mint === mint)
    setNote(
      why
        ? `${why.body} Open Alerts for the same note. A tap opens sell and does not sign.`
        : allowed
          ? 'Alert saved. Checks run at most every 15 minutes, and again when you open the app. Nothing is signed for you.'
          : 'Alert saved on this phone. Notifications are off, so open Alerts to allow them.',
    )
  }

  return (
    <ShellUiPage
      contentContainerClassName="pb-8"
      onRefresh={() => void pullToRefresh()}
      refreshing={quotes.isRefetching}
    >
      <Text className="text-sm leading-5 text-[#8D9BB5]">
        Pins stay on this phone. Star a token on the Markets tab, or paste a mint below. A $100 sale against the pool is
        the risk score.
      </Text>
      <View className="flex-row gap-2">
        <TextInput
          autoCapitalize="none"
          autoCorrect={false}
          className="flex-1 rounded-xl bg-[#131C2E] px-4 py-3 text-base text-[#EEF2FA]"
          onChangeText={setMintText}
          placeholder="Paste a mint to pin"
          placeholderTextColor="#64748B"
          value={mintText}
        />
        <Pressable
          accessibilityRole="button"
          className="min-h-12 items-center justify-center rounded-xl bg-[#2563EB] px-5"
          onPress={add}
        >
          <Text className="text-base font-bold text-white">Pin</Text>
        </Pressable>
      </View>
      {note ? <Text className="text-sm leading-5 text-[#EEF2FA]">{note}</Text> : null}
      {items.length === 0 ? (
        <View className="items-center gap-2 rounded-2xl bg-[#131C2E] px-6 py-10">
          <Text className="text-lg font-bold text-[#EEF2FA]">Nothing pinned yet</Text>
          <Text className="text-center text-sm leading-5 text-[#8D9BB5]">
            Tap the star next to a token on the Markets tab to follow it here.
          </Text>
        </View>
      ) : null}
      {quotes.isLoading ? <Text className="text-sm text-[#8D9BB5]">Reading prices</Text> : null}
      {quotes.error ? <Text className="text-sm text-[#F87171]">{quotes.error.message}</Text> : null}
      {items.map((item) => {
        const row = quotes.data?.rows.find((quote) => quote.mint === item.mint)
        const symbol = row?.symbol && row.symbol !== '?' ? row.symbol : item.symbol
        const saved = readAlerts().find((alert) => alert.mint === item.mint)
        const day = row?.change24hPct ?? null
        return (
          <View key={item.mint} className="gap-3 rounded-2xl bg-[#131C2E] p-4">
            <Pressable
              accessibilityHint="Opens the token: what it really sells for, days to exit, holders"
              accessibilityRole="button"
              className="gap-1"
              onPress={() => router.push({ pathname: '/watchlist/token/[mint]', params: { mint: item.mint } })}
            >
              <View className="flex-row items-baseline justify-between gap-3">
                <Text className="flex-1 text-lg font-bold text-[#EEF2FA]" numberOfLines={1}>
                  {symbol}
                </Text>
                <Text className="text-base font-semibold text-[#EEF2FA]">
                  {row?.priced && row.priceUsd !== null ? price(row.priceUsd) : 'No market data'}
                </Text>
              </View>
              {day !== null ? (
                <Text className={`self-end text-sm font-semibold ${day >= 0 ? 'text-[#34D399]' : 'text-[#F87171]'}`}>
                  24h {day > 0 ? '+' : ''}
                  {day.toFixed(1)}%
                </Text>
              ) : null}
              <Text className="text-sm text-[#8D9BB5]">
                Pool{' '}
                {row?.reserveUsd !== null && row?.reserveUsd !== undefined
                  ? `$${Math.round(row.reserveUsd).toLocaleString('en-US')}`
                  : 'unknown'}
                {row?.lpRemovedPct !== null && row?.lpRemovedPct !== undefined
                  ? ` · ${row.lpRemovedPct.toFixed(1)}% depth removed`
                  : ''}
                {row?.risk !== null && row?.risk !== undefined ? ` · risk ${row.risk} ${row.riskLabel}` : ''}
              </Text>
              {row?.security ? <RiskBadges compact security={row.security} /> : null}
              {row?.reason ? <Text className="text-sm text-[#FBBF24]">{row.reason}</Text> : null}
              {saved ? (
                <Text className="text-xs text-[#34D399]">Alert on. A tap opens the sell screen. It does not sign.</Text>
              ) : null}
            </Pressable>
            <View className="flex-row gap-2">
              <DeskButton
                compact
                label="Sell"
                onPress={() => router.push({ pathname: '/sell/[mint]', params: { mint: item.mint, symbol } })}
              />
              <DeskButton
                compact
                label={editing === item.mint ? 'Close' : 'Alert'}
                onPress={() => setEditing(editing === item.mint ? null : item.mint)}
                tone="ghost"
              />
              <DeskButton
                compact
                label="Remove"
                onPress={() => {
                  unpinWatch(item.mint)
                  setItems(readWatch())
                }}
                tone="ghost"
              />
            </View>
            {editing === item.mint ? (
              <View className="gap-2">
                <TextInput
                  className={FIELD}
                  keyboardType="decimal-pad"
                  onChangeText={setAbove}
                  placeholder="Alert above this USD price"
                  placeholderTextColor="#64748B"
                  value={above}
                />
                <TextInput
                  className={FIELD}
                  keyboardType="decimal-pad"
                  onChangeText={setBelow}
                  placeholder="Alert below this USD price"
                  placeholderTextColor="#64748B"
                  value={below}
                />
                <TextInput
                  className={FIELD}
                  keyboardType="decimal-pad"
                  onChangeText={setDrop}
                  placeholder="Liquidity drop percent"
                  placeholderTextColor="#64748B"
                  value={drop}
                />
                <TextInput
                  className={FIELD}
                  keyboardType="decimal-pad"
                  onChangeText={setSize}
                  placeholder="Tokens to prefill on sell"
                  placeholderTextColor="#64748B"
                  value={size}
                />
                <DeskButton
                  label="Save alert"
                  onPress={() => void saveRule(item.mint, symbol, row?.reserveUsd ?? null)}
                />
              </View>
            ) : null}
          </View>
        )
      })}
      {items.length ? (
        <ModeBanner
          label="15 MINUTE CHECKS"
          note="Background checks use the proxy cache. CoinGecko is not called again inside that window. Opening the app runs the same check."
        />
      ) : null}
      {items.length ? <Attribution /> : null}
    </ShellUiPage>
  )
}
