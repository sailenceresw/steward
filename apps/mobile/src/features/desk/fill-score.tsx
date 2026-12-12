import { Text, View } from 'react-native'
import { price } from '@/features/desk/format'
import type { FillScoreView } from '@/features/desk/types'

/** The gap to the market as a percentage with a sign: +0.12%, -0.38%. */
export function signedPct(value: number): string {
  const n = Math.round(value)
  return `${n > 0 ? '+' : ''}${(n / 100).toFixed(2)}%`
}

function tone(value: number): string {
  if (value >= 0) return 'text-[#34D399]'
  if (value < -100) return 'text-[#F87171]'
  return 'text-[#EEF2FA]'
}

function windowText(seconds: number | null): string {
  if (!seconds) return ''
  return `${Math.round(seconds / 60)} min`
}

/**
 * One fill against the market: the fill price, the pool's volume-weighted price in the minutes
 * before it, and the difference. A fill with no score says why instead of showing a number.
 */
export function FillScoreRow({ fill }: { fill: FillScoreView }) {
  if (fill.exTaxBps === null || fill.marketPriceUsd === null) {
    return <Text className="text-xs leading-5 text-[#8D9BB5]">Fill score: {fill.note ?? 'none'}.</Text>
  }
  const taxed = fill.bps !== null && Math.abs(fill.bps - fill.exTaxBps) >= 1
  return (
    <View className="gap-1 rounded-xl bg-[#0B1120] px-3 py-2">
      <View className="flex-row items-baseline justify-between gap-3">
        <Text className="text-xs font-bold tracking-wide text-[#8D9BB5]">{fill.paper ? 'PAPER FILL VS MARKET' : 'FILL VS MARKET'}</Text>
        <Text className={`text-base font-bold ${tone(fill.exTaxBps)}`}>{signedPct(fill.exTaxBps)}</Text>
      </View>
      <Text className="text-sm text-[#EEF2FA]">
        Fill {price(fill.fillPriceUsd)} · market {price(fill.marketPriceUsd)}
      </Text>
      <Text className="text-xs leading-5 text-[#8D9BB5]">
        Market is the pool&apos;s volume-weighted price over the {windowText(fill.windowSeconds)} before the fill, from {fill.tradeCount}{' '}
        {fill.tradeCount === 1 ? 'trade' : 'trades'}.{taxed ? ` With the transfer tax it is ${signedPct(fill.bps!)}.` : ''}
      </Text>
    </View>
  )
}

/** The run's average at the top: dollar-weighted, ex tax, over the fills that could be scored. */
export function FillAverage({ averageBps, scored, total }: { averageBps: number | null; scored: number; total: number }) {
  if (total === 0) return null
  return (
    <View className="flex-row items-center justify-between gap-3 rounded-2xl bg-[#131C2E] px-4 py-3">
      <View className="flex-1">
        <Text className="text-xs font-bold tracking-wide text-[#8D9BB5]">FILL SCORE</Text>
        <Text className="text-xs leading-5 text-[#8D9BB5]">
          {averageBps === null
            ? `${total} ${total === 1 ? 'fill' : 'fills'}, none scored`
            : `Average of ${scored} of ${total} ${total === 1 ? 'fill' : 'fills'} against the market, weighted by dollars`}
        </Text>
      </View>
      {averageBps !== null ? <Text className={`text-2xl font-bold ${tone(averageBps)}`}>{signedPct(averageBps)}</Text> : null}
    </View>
  )
}
