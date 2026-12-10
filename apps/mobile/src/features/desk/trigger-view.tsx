import { Text, View } from 'react-native'
import { price, when } from '@/features/desk/format'
import type { TriggerView, WatchView } from '@/features/desk/types'

/** Plain words for a trigger, in the same order as the website's description. */
export function triggerWords(t: TriggerView): string {
  const c: string[] = []
  if (t.priceAboveUsd) c.push(`the price rises above ${price(t.priceAboveUsd)}`)
  if (t.priceBelowUsd) c.push(`the price falls under ${price(t.priceBelowUsd)}`)
  if (t.trailingPct) c.push(`the price falls ${t.trailingPct}% from its high`)
  if (t.onHolderAlarm) c.push('the top holders start selling')
  if (t.onDevSell) c.push("the token's creator sells")
  return `when ${c.join(' or ')}`
}

function chips(t: TriggerView): string[] {
  const out: string[] = []
  if (t.priceBelowUsd) out.push(`STOP ${price(t.priceBelowUsd)}`)
  if (t.priceAboveUsd) out.push(`TAKE PROFIT ${price(t.priceAboveUsd)}`)
  if (t.trailingPct) out.push(`TRAILING ${t.trailingPct}%`)
  if (t.onDevSell) out.push('DEV SELLS')
  if (t.onHolderAlarm) out.push('HOLDERS SELL')
  return out
}

/** The trigger as chips, with the plain sentence under them. */
export function TriggerChips({ trigger }: { trigger: TriggerView }) {
  return (
    <View className="gap-2">
      <View className="flex-row flex-wrap gap-2">
        {chips(trigger).map((label) => (
          <View key={label} className="rounded-full bg-[#E8A54B] px-3 py-1">
            <Text className="text-xs font-bold text-[#1C1916]">{label}</Text>
          </View>
        ))}
      </View>
      <Text className="text-sm leading-5 text-[#6F6558] dark:text-[#A39888]">
        Waits and sells {triggerWords(trigger)}. Watches for {Math.round(trigger.watchHours / 24) || 1} days.
      </Text>
    </View>
  )
}

/** Armed, fired or ended: what the proxy saw at its last check. */
export function WatchCard({ trigger, watch }: { trigger: TriggerView; watch: WatchView }) {
  const stopAt = trigger.trailingPct && watch.peakUsd ? watch.peakUsd * (1 - trigger.trailingPct / 100) : null
  const state = watch.endedAt && !watch.firedAt ? 'ENDED' : watch.firedAt ? 'FIRED' : 'ARMED'
  const tone = state === 'FIRED' ? '#8FBF9F' : state === 'ENDED' ? '#A39888' : '#E8A54B'
  return (
    <View
      accessibilityLabel={`${state}. ${triggerWords(trigger)}`}
      className="gap-2 rounded-2xl bg-[#1C1916] px-4 py-4"
    >
      <View className="flex-row items-center gap-2">
        <View className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: tone }} />
        <Text className="text-xs font-bold" style={{ color: tone }}>
          {state}
        </Text>
      </View>
      <TriggerChips trigger={trigger} />
      <Text className="text-sm text-[#F4EFE6]">
        Armed at {price(watch.armPriceUsd)} on {when(watch.armedAt)}. Watch ends {when(watch.endsAt)}.
      </Text>
      {trigger.trailingPct ? (
        <Text className="text-sm text-[#F4EFE6]">
          High so far {price(watch.peakUsd)}. Stop level {price(stopAt)}.
        </Text>
      ) : null}
      {watch.marketPriceUsd !== null || watch.probePriceUsd !== null ? (
        <Text className="text-sm text-[#A39888]">
          Last check {watch.checkedAt ? when(watch.checkedAt) : '—'}: pool {price(watch.marketPriceUsd)}, Jupiter{' '}
          {price(watch.probePriceUsd)}.
        </Text>
      ) : null}
      {state === 'ARMED' ? (
        <Text className="text-sm leading-5 text-[#A39888]">
          {watch.note ? `${watch.note}. ` : 'Not checked yet. '}The proxy checks every 5 minutes. When it fires, the
          exit is planned from that moment and this phone gets a notification. You still sign each sale.
        </Text>
      ) : null}
      {watch.firedAt ? (
        <Text className="text-sm leading-5 text-[#8FBF9F]">
          Fired {when(watch.firedAt)}: {watch.reason}.
        </Text>
      ) : null}
      {watch.endReason ? <Text className="text-sm leading-5 text-[#E07A5F]">{watch.endReason}</Text> : null}
    </View>
  )
}
