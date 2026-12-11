import { Card } from 'heroui-native/card'
import { Linking, Text, View } from 'react-native'

import summary from '@/features/desk/data/backtest-summary.json'
import { DeskButton } from '@/features/desk/ui'

/** The web page with every token, its numbers and the method. */
export const RESULTS_URL = 'https://steward-sigma-lemon.vercel.app/results'

const usd0 = (v: number) => `$${Math.round(v).toLocaleString('en-US')}`

function runDate(iso: string) {
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

/**
 * The backtest headline, copied from apps/web/data/results.json at build time by
 * scripts/backtest-summary.cjs. No network call: these are the numbers the web shows.
 */
export function BacktestCard() {
  const s = summary
  return (
    <Card className="gap-3 p-5">
      <Card.Title className="text-xl font-bold">Backtest</Card.Title>
      <View className="flex-row items-baseline gap-2">
        <Text className="text-3xl font-semibold text-[#F87171]">
          {s.crushed} of {s.tokens}
        </Text>
        <Text className="text-sm text-[#8D9BB5]">tokens</Text>
      </View>
      <Card.Description className="leading-relaxed">
        Selling a {usd0(s.positionUsd)} bag in one swap would have lost more than half in {s.crushed} of the {s.tokens}{' '}
        long-tail Solana tokens we replayed. Median loss {s.crushedMedianLossPct}%.
      </Card.Description>
      <Card.Description className="leading-relaxed">
        Against equal hourly slices with no guards, the Steward plan came out ahead in {s.vsNaive.stewardAhead}, the
        slices in {s.vsNaive.naiveAhead}, and {s.vsNaive.close} were close. Steward does not promise a better price. It
        will not sell into a pool that cannot take the size.
      </Card.Description>
      <Text className="text-xs leading-relaxed text-[#8D9BB5]">
        Run on {runDate(s.generatedAt)} over the past {s.startDaysAgo} days of CoinGecko hourly candles, a{' '}
        {s.deadlineHours}-hour deadline, {s.maxImpactBps / 100}% impact cap and {s.maxParticipationPct}% of hourly
        volume. {s.skipped} tokens were skipped for too little price history. These are estimates.
      </Text>
      <DeskButton label="See every token" onPress={() => void Linking.openURL(RESULTS_URL)} tone="ghost" />
    </Card>
  )
}
