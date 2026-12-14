import { Pressable, Text, View } from 'react-native'
import { price, shortMint } from '@/features/desk/format'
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
  showMint = false,
}: {
  rows: TrendingRow[]
  pinned: Set<string>
  onOpen: (row: TrendingRow) => void
  onStar: (row: TrendingRow) => void
  /** Adds the address, for lists where two tokens can share a name. */
  showMint?: boolean
}) {
  return (
    <View className="gap-2">
      {rows.map((row, i) => {
        const on = pinned.has(row.mint)
        const day = row.change24hPct
        return (
          <View key={row.mint} className="flex-row items-center gap-2 rounded-2xl bg-[#131C2E] pl-4">
            <Pressable
              accessibilityHint="Opens the token: what it really sells for, days to exit, holders"
              accessibilityLabel={`${row.symbol}, ${price(row.priceUsd)}, 24 hours ${pct(day)}`}
              accessibilityRole="button"
              className="min-h-16 flex-1 justify-center gap-1 py-3"
              onPress={() => onOpen(row)}
            >
              <View className="flex-row items-baseline gap-2">
                <Text className="text-xs text-[#8D9BB5]">{i + 1}</Text>
                <Text className="text-base font-bold text-[#EEF2FA]" numberOfLines={1}>
                  {row.symbol}
                </Text>
                <Text className="flex-1 text-xs text-[#8D9BB5]" numberOfLines={1}>
                  {row.name}
                </Text>
              </View>
              <Text className="text-sm text-[#EEF2FA]">
                {price(row.priceUsd)} · 1h {pct(row.change1hPct)} ·{' '}
                <Text style={{ color: day === null ? '#8D9BB5' : day >= 0 ? '#34D399' : '#F87171' }}>
                  24h {pct(day)}
                </Text>
              </Text>
              <Text className="text-xs text-[#8D9BB5]">
                {row.marketCapUsd !== undefined
                  ? `Market cap ${compactUsd(row.marketCapUsd ?? null)}${row.rank ? ` · CoinGecko #${row.rank}` : ''} · 24h volume ${compactUsd(row.volumeH24Usd)}`
                  : `Liquidity ${compactUsd(row.reserveUsd)} · 24h volume ${compactUsd(row.volumeH24Usd)} · ${row.dex}`}
              </Text>
              {showMint ? <Text className="text-xs text-[#8D9BB5]">Address {shortMint(row.mint)}</Text> : null}
            </Pressable>
            <Pressable
              accessibilityLabel={on ? `Remove ${row.symbol} from the watchlist` : `Pin ${row.symbol} to the watchlist`}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              className="h-16 w-16 items-center justify-center"
              hitSlop={8}
              onPress={() => onStar(row)}
            >
              <Text className="text-2xl" style={{ color: on ? '#FBBF24' : '#64748B' }}>
                {on ? '★' : '☆'}
              </Text>
            </Pressable>
          </View>
        )
      })}
    </View>
  )
}
