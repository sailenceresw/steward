import { useRouter } from 'expo-router'
import { Card } from 'heroui-native/card'
import { Text, View } from 'react-native'

import data from '@/features/desk/data/backtest-all.json'
import { DeskButton } from '@/features/desk/ui'

const usd0 = (v: number) => `$${Math.round(v).toLocaleString('en-US')}`
const count = (v: number) => v.toLocaleString('en-US')

/**
 * The backtest headline in Settings. The numbers are the Backtest tab's, bundled at build time
 * by scripts/backtest-summary.cjs. No network call.
 */
export function BacktestCard() {
  const router = useRouter()
  const { overall, params } = data
  return (
    <Card className="gap-3 p-5">
      <Card.Title className="text-xl font-bold">Backtest</Card.Title>
      <View className="flex-row items-baseline gap-2">
        <Text className="text-3xl font-semibold text-[#F87171]">
          {count(overall.crushed)} of {count(overall.tested)}
        </Text>
        <Text className="text-sm text-[#8D9BB5]">tokens</Text>
      </View>
      <Card.Description className="leading-relaxed">
        Selling a {usd0(params.positionUsd)} bag in one swap would have lost more than half in {count(overall.crushed)} of
        the {count(overall.tested)} Solana tokens we replayed. The plan never paid more than {overall.maxPlanPct}% on what
        it sold, and sold the whole bag in {count(overall.soldAll)}.
      </Card.Description>
      <DeskButton label="Open the backtest" onPress={() => router.push({ pathname: '/markets', params: { view: 'backtest' } })} tone="ghost" />
    </Card>
  )
}
