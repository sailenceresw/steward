import { useQuery } from '@tanstack/react-query'
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { useCallback, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { AllTokens } from '@/features/desk/all-tokens'
import { fetchTrending } from '@/features/desk/api'
import { BacktestView } from '@/features/desk/backtest-view'
import { pinWatch, readWatch, unpinWatch } from '@/features/desk/local-store'
import { TrendingList } from '@/features/desk/trending-list'
import type { TrendingRow } from '@/features/desk/types'
import { Attribution } from '@/features/desk/ui'
import { useDesk } from '@/features/desk/use-desk'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'

type MarketsTab = 'trending' | 'all' | 'backtest'

const TABS: [MarketsTab, string][] = [
  ['trending', 'Trending'],
  ['all', 'All tokens'],
  ['backtest', 'Backtest'],
]

/** Markets: what is moving on Solana. Pins live on the Watchlist tab. */
export function MarketsScreen() {
  const desk = useDesk()
  const router = useRouter()
  const [pins, setPins] = useState(() => new Set(readWatch().map((item) => item.mint)))
  // steward://markets?view=backtest opens the Backtest tab.
  const params = useLocalSearchParams<{ view?: string }>()
  const [view, setView] = useState<MarketsTab>(() => (TABS.some(([key]) => key === params.view) ? (params.view as MarketsTab) : 'trending'))
  // One list for every phone, cached on the proxy for 10 minutes.
  const trending = useQuery({
    queryFn: () => fetchTrending(desk.apiUrl),
    queryKey: ['trending', desk.apiUrl],
    staleTime: 10 * 60_000,
  })

  // A pin removed on the Watchlist tab clears its star here.
  useFocusEffect(useCallback(() => setPins(new Set(readWatch().map((item) => item.mint))), []))

  const open = (row: TrendingRow) => router.push({ pathname: '/markets/token/[mint]', params: { mint: row.mint } })

  function star(row: TrendingRow) {
    if (pins.has(row.mint)) unpinWatch(row.mint)
    else pinWatch(row.mint, row.symbol)
    setPins(new Set(readWatch().map((item) => item.mint)))
  }

  return (
    <ShellUiPage
      contentContainerClassName="pb-8"
      onRefresh={view === 'trending' ? () => void trending.refetch() : undefined}
      refreshing={view === 'trending' && trending.isRefetching}
    >
      <View accessibilityRole="tablist" className="flex-row rounded-2xl bg-[#131C2E] p-1">
        {TABS.map(([key, tab]) => (
          <Pressable
            accessibilityRole="tab"
            accessibilityState={{ selected: view === key }}
            className={`min-h-11 flex-1 items-center justify-center rounded-xl ${view === key ? 'bg-[#2563EB]' : ''}`}
            key={key}
            onPress={() => setView(key)}
          >
            <Text className={`text-base font-semibold ${view === key ? 'text-white' : 'text-[#8D9BB5]'}`}>
              {tab}
            </Text>
          </Pressable>
        ))}
      </View>
      {view === 'backtest' ? (
        <>
          <BacktestView onOpen={(mint) => router.push({ pathname: '/markets/token/[mint]', params: { mint } })} />
          <Attribution />
        </>
      ) : view === 'all' ? (
        <>
          <AllTokens apiUrl={desk.apiUrl} onOpen={open} onStar={star} pinned={pins} />
          <Attribution />
        </>
      ) : (
        <>
          <View className="gap-2">
            <Text className="text-2xl font-bold text-[#EEF2FA]">Trending on Solana</Text>
            <Text className="text-sm leading-5 text-[#8D9BB5]">
              Trending on CoinGecko now. Tap a token to see what it really sells for, or the star to follow it.
            </Text>
          </View>
          {trending.isLoading ? <Text className="text-sm text-[#8D9BB5]">Reading trending pools</Text> : null}
          {trending.error ? <Text className="text-sm text-[#F87171]">{trending.error.message}</Text> : null}
          {trending.data?.note ? <Text className="text-sm text-[#5B9BFF]">{trending.data.note}</Text> : null}
          {trending.data ? <TrendingList onOpen={open} onStar={star} pinned={pins} rows={trending.data.rows.slice(0, 10)} /> : null}
          {trending.data?.rows.length ? <Attribution /> : null}
        </>
      )}
    </ShellUiPage>
  )
}
