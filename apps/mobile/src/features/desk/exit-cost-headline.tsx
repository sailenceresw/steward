import { exitCostTotal } from '@steward-pocket/desk'
import { Text, View } from 'react-native'
import { usd } from '@/features/desk/format'
import type { ExitRow } from '@/features/desk/types'
import { DeskButton } from '@/features/desk/ui'

function percent(bps: number): string {
  const pct = bps / 100
  return `${Math.abs(pct) >= 10 ? pct.toFixed(0) : pct.toFixed(1)}%`
}

function Line({ label, value, tone = 'plain' }: { label: string; value: string; tone?: 'plain' | 'bad' }) {
  return (
    <View className="flex-row items-baseline justify-between gap-3">
      <Text className="text-base text-[#8D9BB5]">{label}</Text>
      <Text className={`text-3xl font-bold ${tone === 'bad' ? 'text-[#F87171]' : 'text-[#EEF2FA]'}`}>{value}</Text>
    </View>
  )
}

/**
 * Wallet says, Cash out and Exit cost for the whole portfolio. A token with no exit value cannot be
 * costed, so it is left out of all three, and the card says how many. Without onPlan there is no
 * button: the read-only lookup cannot plan a sale for someone else's wallet.
 */
export function ExitCostHeadline({ rows, onPlan }: { rows: ExitRow[]; onPlan?: (row: ExitRow) => void }) {
  const total = exitCostTotal(rows)
  if (total.walletSaysUsd <= 0) return null
  const worst = total.worstMint ? rows.find((row) => row.mint === total.worstMint) : undefined
  const cost = total.exitCostBps === null ? usd(total.exitCostUsd) : `${usd(total.exitCostUsd)} (${percent(total.exitCostBps)})`
  return (
    <View className="gap-3 rounded-2xl bg-[#131C2E] px-4 py-4">
      <Line label="Wallet says" value={usd(total.walletSaysUsd)} />
      <Line label="Cash out" value={usd(total.cashOutUsd)} />
      <Line label="Exit cost" tone={total.exitCostUsd > 0 ? 'bad' : 'plain'} value={cost} />
      <Text className="text-base font-semibold leading-6 text-[#EEF2FA]">Know what you can really sell. Then sell it safely.</Text>
      {total.leftOut > 0 ? (
        <Text className="text-xs leading-5 text-[#8D9BB5]">
          {total.leftOut === 1 ? '1 token has' : `${total.leftOut} tokens have`} no Cash out figure, so {total.leftOut === 1 ? 'it is' : 'they are'} left out of these totals.
        </Text>
      ) : null}
      {onPlan && worst ? <DeskButton label={`Plan exit · ${worst.symbol}`} onPress={() => onPlan(worst)} /> : null}
    </View>
  )
}
