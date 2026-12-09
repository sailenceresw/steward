import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import { fetchTop, fetchTrending, fetchWatch } from '@/features/desk/api'
import { checkWatchAlerts } from '@/features/desk/background-watch'
import { pinWatch, readAlerts, readWatch, saveAlert, unpinWatch, type PriceAlert } from '@/features/desk/local-store'
import { Attribution, DeskButton, ModeBanner } from '@/features/desk/ui'
import { ensureNotificationPermission } from '@/features/desk/notify'
import { useDesk } from '@/features/desk/use-desk'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'
import { mintFromScan } from '@/features/desk/format'
import { TrendingList } from '@/features/desk/trending-list'
import type { TrendingRow } from '@/features/desk/types'

export function WatchScreen() {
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
    queryFn: () => fetchWatch(desk.apiUrl, items.map((item) => item.mint)),
    queryKey: ['watch', desk.apiUrl, items.map((item) => item.mint).join(',')],
    staleTime: 15 * 60_000,
  })
  // One list for every phone, cached on the proxy for 10 minutes.
  const trending = useQuery({
    queryFn: () => fetchTrending(desk.apiUrl),
    queryKey: ['trending', desk.apiUrl],
    staleTime: 10 * 60_000,
  })
  // Top Solana tokens by market cap: read only when the switch is on Top.
  const [view, setView] = useState<'trending' | 'top'>('trending')
  const top = useQuery({
    enabled: view === 'top',
    queryFn: () => fetchTop(desk.apiUrl),
    queryKey: ['top', desk.apiUrl],
    staleTime: 10 * 60_000,
  })
  const list = view === 'top' ? top : trending
  const pinned = new Set(items.map((item) => item.mint))

  function refresh() {
    setItems(readWatch())
  }

  function star(row: TrendingRow) {
    if (pinned.has(row.mint)) unpinWatch(row.mint)
    else pinWatch(row.mint, row.symbol)
    refresh()
  }

  async function pullToRefresh() {
    refresh()
    await Promise.all([list.refetch(), items.length ? quotes.refetch() : null])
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
    refresh()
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
    <ShellUiPage contentContainerClassName="pb-8" onRefresh={() => void pullToRefresh()} refreshing={list.isRefetching}>
      <View className="gap-2">
        <Text className="text-3xl font-bold text-[#1C1916] dark:text-[#F4EFE6]">Watchlist</Text>
        <Text className="text-base leading-6 text-[#6F6558] dark:text-[#A39888]">
          Pins stay on this phone. Prices come from the proxy, which keeps the CoinGecko key. A $100 sale against the pool is the risk score.
        </Text>
      </View>
      <View className="gap-2">
        <View accessibilityRole="tablist" className="flex-row gap-2">
          {(['trending', 'top'] as const).map((key) => (
            <Pressable
              accessibilityRole="tab"
              accessibilityState={{ selected: view === key }}
              className={`min-h-12 flex-1 items-center justify-center rounded-full border ${view === key ? 'border-[#E8A54B] bg-[#E8A54B]' : 'border-[#6F6558]'}`}
              key={key}
              onPress={() => setView(key)}
            >
              <Text className={`text-base font-bold ${view === key ? 'text-[#1C1916]' : 'text-[#6F6558] dark:text-[#A39888]'}`}>
                {key === 'trending' ? 'Trending' : 'Top by market cap'}
              </Text>
            </Pressable>
          ))}
        </View>
        <Text className="text-xl font-bold text-[#1C1916] dark:text-[#F4EFE6]">{view === 'top' ? 'Top Solana tokens' : 'Trending on Solana'}</Text>
        <Text className="text-sm leading-5 text-[#6F6558] dark:text-[#A39888]">
          {view === 'top'
            ? 'CoinGecko market cap order for the Solana ecosystem, without SOL, stablecoins, wrapped BTC, staked SOL and tokenized funds. Only coins with a Solana mint, so each one can be planned and sold. Tap a row to see what it really sells for. Tap the star to pin it.'
            : 'CoinGecko on-chain trending pools, one row per token. Tap a row to see what it really sells for. Tap the star to pin it.'}
        </Text>
        {list.isLoading ? <Text className="text-sm text-[#6F6558] dark:text-[#A39888]">{view === 'top' ? 'Reading top tokens' : 'Reading trending pools'}</Text> : null}
        {list.error ? <Text className="text-sm text-[#E07A5F]">{list.error.message}</Text> : null}
        {list.data?.note ? <Text className="text-sm text-[#E8A54B]">{list.data.note}</Text> : null}
        {list.data ? (
          <TrendingList
            onOpen={(row) => router.push({ pathname: '/watch/token/[mint]', params: { mint: row.mint } })}
            onStar={star}
            pinned={pinned}
            rows={list.data.rows.slice(0, view === 'top' ? 25 : 10)}
          />
        ) : null}
        {list.data?.rows.length ? <Attribution /> : null}
      </View>
      <Text className="text-xl font-bold text-[#1C1916] dark:text-[#F4EFE6]">Pinned</Text>
      <TextInput
        autoCapitalize="none"
        autoCorrect={false}
        className="rounded-2xl bg-[#1C1916] px-4 py-3 text-base text-[#F4EFE6]"
        onChangeText={setMintText}
        placeholder="Paste a mint to pin"
        placeholderTextColor="#6F6558"
        value={mintText}
      />
      <DeskButton label="Pin this mint" onPress={add} tone="ghost" />
      {quotes.isLoading ? <Text className="text-sm text-[#6F6558] dark:text-[#A39888]">Reading prices</Text> : null}
      {quotes.error ? <Text className="text-sm text-[#E07A5F]">{quotes.error.message}</Text> : null}
      {items.map((item) => {
        const row = quotes.data?.rows.find((quote) => quote.mint === item.mint)
        const symbol = row?.symbol && row.symbol !== '?' ? row.symbol : item.symbol
        const saved = readAlerts().find((alert) => alert.mint === item.mint)
        return (
          <View key={item.mint} className="gap-2 rounded-2xl bg-[#1C1916] px-4 py-4">
            <Text className="text-lg font-bold text-[#F4EFE6]">{symbol}</Text>
            <Text className="text-sm text-[#F4EFE6]">
              {row?.priced && row.priceUsd !== null ? `$${row.priceUsd}` : 'No market data'}
              {row?.change24hPct !== null && row?.change24hPct !== undefined ? ` · 24h ${row.change24hPct.toFixed(1)}%` : ''}
            </Text>
            <Text className="text-sm text-[#A39888]">
              Pool {row?.reserveUsd !== null && row?.reserveUsd !== undefined ? `$${Math.round(row.reserveUsd).toLocaleString('en-US')}` : 'unknown'}
              {row?.lpRemovedPct !== null && row?.lpRemovedPct !== undefined ? ` · ${row.lpRemovedPct.toFixed(1)}% depth removed` : ''}
              {row?.risk !== null && row?.risk !== undefined ? ` · risk ${row.risk} ${row.riskLabel}` : ''}
            </Text>
            {row?.reason ? <Text className="text-sm text-[#E8A54B]">{row.reason}</Text> : null}
            {saved ? <Text className="text-xs text-[#8FBF9F]">Alert on. A tap opens the sell screen. It does not sign.</Text> : null}
            <DeskButton label="Sell" onPress={() => router.push({ pathname: '/sell/[mint]', params: { mint: item.mint, symbol } })} />
            <DeskButton
              label={editing === item.mint ? 'Close alert' : 'Set alert'}
              onPress={() => setEditing(editing === item.mint ? null : item.mint)}
              tone="onDark"
            />
            {editing === item.mint ? (
              <View className="gap-2">
                <TextInput className="rounded-xl bg-[#12100E] px-3 py-2 text-[#F4EFE6]" keyboardType="decimal-pad" onChangeText={setAbove} placeholder="Alert above this USD price" placeholderTextColor="#6F6558" value={above} />
                <TextInput className="rounded-xl bg-[#12100E] px-3 py-2 text-[#F4EFE6]" keyboardType="decimal-pad" onChangeText={setBelow} placeholder="Alert below this USD price" placeholderTextColor="#6F6558" value={below} />
                <TextInput className="rounded-xl bg-[#12100E] px-3 py-2 text-[#F4EFE6]" keyboardType="decimal-pad" onChangeText={setDrop} placeholder="Liquidity drop percent" placeholderTextColor="#6F6558" value={drop} />
                <TextInput className="rounded-xl bg-[#12100E] px-3 py-2 text-[#F4EFE6]" keyboardType="decimal-pad" onChangeText={setSize} placeholder="Tokens to prefill on sell" placeholderTextColor="#6F6558" value={size} />
                <DeskButton label="Save alert" onPress={() => void saveRule(item.mint, symbol, row?.reserveUsd ?? null)} />
              </View>
            ) : null}
            <DeskButton
              label="Remove pin"
              onPress={() => {
                unpinWatch(item.mint)
                refresh()
              }}
              tone="onDark"
            />
          </View>
        )
      })}
      {note ? <Text className="text-sm leading-5 text-[#1C1916] dark:text-[#F4EFE6]">{note}</Text> : null}
      <ModeBanner label="15 MINUTE CHECKS" note="Background checks use the proxy cache. CoinGecko is not called again inside that window. Opening the app runs the same check." />
      <Attribution />
    </ShellUiPage>
  )
}
