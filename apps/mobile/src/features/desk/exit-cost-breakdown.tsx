import { exitCostBreakdown, type ExitCause } from '@steward-pocket/desk'
import { Pressable, Text, View } from 'react-native'
import { usd } from '@/features/desk/format'
import type { ExitRow } from '@/features/desk/types'

export const CAUSE_LABEL: Record<ExitCause, string> = {
  impact: 'Price impact',
  tax: 'Transfer tax',
  noRoute: 'No route',
  guards: 'Held by guards',
}

const CAUSE_NOTE: Record<ExitCause, string> = {
  impact: 'Jupiter quote curve',
  tax: 'Token-2022 fee',
  noRoute: 'No pool or quote. Left out of the totals',
  guards: 'LP pull, holder race or cooldown. Part of Cash out',
}

const ORDER: ExitCause[] = ['impact', 'tax', 'noRoute', 'guards']

/** The tokens behind one cause, for filtering the Portfolio list. */
export function rowsForCause(rows: ExitRow[], cause: ExitCause): ExitRow[] {
  const mints = new Set(exitCostBreakdown(rows).mints[cause])
  return rows.filter((row) => mints.has(row.mint))
}

/**
 * Where the Exit cost comes from. Price impact and transfer tax add up to the Exit cost. No route and
 * Held by guards are what cannot be sold right now. Tapping a cause filters the token list to it; a
 * second tap clears the filter.
 */
export function ExitCostBreakdown({
  rows,
  selected,
  onSelect,
}: {
  rows: ExitRow[]
  selected: ExitCause | null
  onSelect: (cause: ExitCause | null) => void
}) {
  const b = exitCostBreakdown(rows)
  const usdFor: Record<ExitCause, number> = {
    impact: b.priceImpactUsd,
    tax: b.transferTaxUsd,
    noRoute: b.noRouteUsd,
    guards: b.heldByGuardsUsd,
  }
  if (rows.length === 0) return null
  return (
    <View className="gap-1 rounded-2xl bg-[#131C2E] px-2 py-2">
      <Text className="px-2 pt-1 text-xs font-bold tracking-wide text-[#8D9BB5]">WHERE THE EXIT COST COMES FROM</Text>
      {ORDER.map((cause) => {
        const count = b.mints[cause].length
        const active = selected === cause
        return (
          <Pressable
            accessibilityLabel={`${CAUSE_LABEL[cause]} ${usd(usdFor[cause])}, ${count} ${count === 1 ? 'token' : 'tokens'}`}
            accessibilityRole="button"
            accessibilityState={{ disabled: count === 0, selected: active }}
            className={`flex-row items-center justify-between gap-3 rounded-xl px-2 py-2 ${active ? 'bg-[#1E2A44]' : ''}`}
            disabled={count === 0}
            key={cause}
            onPress={() => onSelect(active ? null : cause)}
          >
            <View className="flex-1">
              <Text className={`text-base font-semibold ${count === 0 ? 'text-[#5A6680]' : 'text-[#EEF2FA]'}`}>{CAUSE_LABEL[cause]}</Text>
              <Text className="text-xs text-[#8D9BB5]">
                {CAUSE_NOTE[cause]} · {count} {count === 1 ? 'token' : 'tokens'}
              </Text>
            </View>
            <Text className={`text-lg font-bold ${count === 0 ? 'text-[#5A6680]' : cause === 'guards' ? 'text-[#FBBF24]' : 'text-[#F87171]'}`}>
              {usd(usdFor[cause])}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )
}
