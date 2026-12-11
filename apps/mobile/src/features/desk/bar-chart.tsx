import { Pressable, Text, View } from 'react-native'

/** Chart colours, checked for colour-blind separation and 3:1 contrast on the app's dark cards. */
export const CHART = { oneSwap: '#E76624', plan: '#338CED', axis: '#2A3852' } as const

export type Bar = { key: string; label: string; value: number; display: string }

/**
 * Horizontal bars from one baseline. Thin (16px) with a rounded data end, a fixed label
 * column on the left and the value in text ink on the right, so nothing sits inside a bar.
 * With onPress each bar is a button; the others dim while one is selected.
 */
export function BarChart({
  bars,
  color,
  max,
  onPress,
  selected,
  unit,
}: {
  bars: Bar[]
  color: string
  /** The value a full-width bar stands for. Defaults to the largest bar. */
  max?: number
  onPress?: (key: string) => void
  selected?: string | null
  /** Read after each value by a screen reader, such as "tokens". */
  unit: string
}) {
  const top = max ?? Math.max(1, ...bars.map((b) => b.value))
  return (
    <View className="gap-1.5">
      {bars.map((bar) => {
        const share = Math.max(0, Math.min(1, bar.value / top))
        const dim = selected && selected !== bar.key
        const row = (
          <View className="min-h-8 flex-row items-center gap-2" style={{ opacity: dim ? 0.35 : 1 }}>
            <Text className="w-24 text-xs text-[#8D9BB5]">{bar.label}</Text>
            <View className="flex-1 justify-center border-l" style={{ borderLeftColor: CHART.axis }}>
              <View
                style={{
                  backgroundColor: color,
                  borderBottomRightRadius: 4,
                  borderTopRightRadius: 4,
                  height: 16,
                  // A value above zero always shows a sliver.
                  width: bar.value > 0 ? `${Math.max(share * 100, 1.5)}%` : 0,
                }}
              />
            </View>
            <Text className="w-14 text-right text-xs font-semibold text-[#EEF2FA]" style={{ fontVariant: ['tabular-nums'] }}>
              {bar.display}
            </Text>
          </View>
        )
        const label = `${bar.label}: ${bar.display} ${unit}`
        return onPress ? (
          <Pressable
            accessibilityLabel={label}
            accessibilityRole="button"
            accessibilityState={{ selected: selected === bar.key }}
            key={bar.key}
            onPress={() => onPress(bar.key)}
          >
            {row}
          </Pressable>
        ) : (
          <View accessibilityLabel={label} accessible key={bar.key}>
            {row}
          </View>
        )
      })}
    </View>
  )
}
