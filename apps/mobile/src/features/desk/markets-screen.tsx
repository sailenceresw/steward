import { useQuery } from '@tanstack/react-query'
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { useCallback, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { fetchTop, fetchTrending } from '@/features/desk/api'
import { BacktestView } from '@/features/desk/backtest-view'
import { pinWatch, readWatch, unpinWatch } from '@/features/desk/local-store'
import { TrendingList } from '@/features/desk/trending-list'
import type { TrendingRow } from '@/features/desk/types'
import { Attribution } from '@/features/desk/ui'
import { useDesk } from '@/features/desk/use-desk'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'

type ListKind = 'trending' | 'top'
type MarketsTab = ListKind | 'backtest'

const TABS: [MarketsTab, string][] = [
  ['trending', 'Trending'],
  ['top', 'Top'],
  ['backtest', 'Backtest'],
]

const COPY: Record<ListKind, { title: string; note: string; loading: string }> = {
  trending: {
    title: 'Trending on Solana',
    note: 'CoinGecko on-chain trending pools, one row per token. Tap a row to see what it really sells for. Tap the star to add it to your watchlist.',
    loading: 'Reading trending pools',
  },
  top: {
    title: 'Top Solana tokens',
    note: 'CoinGecko market cap order for the Solana ecosystem, without SOL, stablecoins, wrapped BTC, staked SOL and tokenized funds. Only coins with a Solana mint, so each one can be planned and sold.',
    loading: 'Reading top tokens',
  },
}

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
  // Top by market cap is read only when its tab is open.
  const top = useQuery({
    enabled: view === 'top',
    queryFn: () => fetchTop(desk.apiUrl),
    queryKey: ['top', desk.apiUrl],
    staleTime: 10 * 60_000,
  })
  const list = view === 'top' ? top : trending
  const copy = COPY[view === 'top' ? 'top' : 'trending']

  // A pin removed on the Watchlist tab clears its star here.
  useFocusEffect(useCallback(() => setPins(new Set(readWatch().map((item) => item.mint))), []))

  function star(row: TrendingRow) {
    if (pins.has(row.mint)) unpinWatch(row.mint)
    else pinWatch(row.mint, row.symbol)
    setPins(new Set(readWatch().map((item) => item.mint)))
  }

  return (
    <ShellUiPage
      contentContainerClassName="pb-8"
      onRefresh={view === 'backtest' ? undefined : () => void list.refetch()}
      refreshing={view === 'backtest' ? false : list.isRefetching}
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
      ) : (
        <>
          <View className="gap-2">
            <Text className="text-2xl font-bold text-[#EEF2FA]">{copy.title}</Text>
            <Text className="text-sm leading-5 text-[#8D9BB5]">{copy.note}</Text>
          </View>
          {list.isLoading ? <Text className="text-sm text-[#8D9BB5]">{copy.loading}</Text> : null}
          {list.error ? <Text className="text-sm text-[#F87171]">{list.error.message}</Text> : null}
          {list.data?.note ? <Text className="text-sm text-[#5B9BFF]">{list.data.note}</Text> : null}
          {list.data ? (
            <TrendingList
              onOpen={(row) => router.push({ pathname: '/markets/token/[mint]', params: { mint: row.mint } })}
              onStar={star}
              pinned={pins}
              rows={list.data.rows.slice(0, view === 'top' ? 25 : 10)}
            />
          ) : null}
          {list.data?.rows.length ? <Attribution /> : null}
        </>
      )}
    </ShellUiPage>
  )
}
