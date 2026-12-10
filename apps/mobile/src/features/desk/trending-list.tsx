import { Pressable, Text, View } from 'react-native'
import { price } from '@/features/desk/format'
import type { TrendingRow } from '@/features/desk/types'

function pct(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—'
  return `${value > 0 ? '+' : ''}${value.toFixed(1)}%`
}

function compactUsd(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—'
  if (value >= 1e9) return `$${(value / 1e9).toFixed(1)}B`
  if (value >= 1e6) return `$${(value / 1e6).toFixed(1)}M`
  if (value >= 1e3) return `$${(value / 1e3).toFixed(0)}K`
  return `$${Math.round(value)}`
}

/** CoinGecko's trending Solana tokens. A tap opens the token. The star pins it to the watchlist. */
export function TrendingList({
  rows,
  pinned,
  onOpen,
  onStar,
}: {
  rows: TrendingRow[]
  pinned: Set<string>
  onOpen: (row: TrendingRow) => void
  onStar: (row: TrendingRow) => void
}) {
  return (
    <View className="gap-2">
      {rows.map((row, i) => {
        const on = pinned.has(row.mint)
        const day = row.change24hPct
        return (
          <View key={row.mint} className="flex-row items-center gap-2 rounded-2xl bg-[#1C1916] pl-4">
            <Pressable
              accessibilityHint="Opens the token: what it really sells for, days to exit, holders"
              accessibilityLabel={`${row.symbol}, ${price(row.priceUsd)}, 24 hours ${pct(day)}`}
              accessibilityRole="button"
              className="min-h-16 flex-1 justify-center gap-1 py-3"
              onPress={() => onOpen(row)}
            >
              <View className="flex-row items-baseline gap-2">
                <Text className="text-xs text-[#A39888]">{i + 1}</Text>
                <Text className="text-base font-bold text-[#F4EFE6]" numberOfLines={1}>
                  {row.symbol}
                </Text>
                <Text className="flex-1 text-xs text-[#A39888]" numberOfLines={1}>
                  {row.name}
                </Text>
              </View>
              <Text className="text-sm text-[#F4EFE6]">
                {price(row.priceUsd)} · 1h {pct(row.change1hPct)} ·{' '}
                <Text style={{ color: day === null ? '#A39888' : day >= 0 ? '#8FBF9F' : '#E07A5F' }}>
                  24h {pct(day)}
                </Text>
              </Text>
              <Text className="text-xs text-[#A39888]">
                {row.marketCapUsd !== undefined
                  ? `Market cap ${compactUsd(row.marketCapUsd ?? null)}${row.rank ? ` · CoinGecko #${row.rank}` : ''} · 24h volume ${compactUsd(row.volumeH24Usd)}`
                  : `Liquidity ${compactUsd(row.reserveUsd)} · 24h volume ${compactUsd(row.volumeH24Usd)} · ${row.dex}`}
              </Text>
            </Pressable>
            <Pressable
              accessibilityLabel={on ? `Remove ${row.symbol} from the watchlist` : `Pin ${row.symbol} to the watchlist`}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              className="h-16 w-16 items-center justify-center"
              hitSlop={8}
              onPress={() => onStar(row)}
            >
              <Text className="text-2xl" style={{ color: on ? '#E8A54B' : '#6F6558' }}>
                {on ? '★' : '☆'}
              </Text>
            </Pressable>
          </View>
        )
      })}
    </View>
  )
}
