import { Image, Linking, Pressable, Text, View } from 'react-native'
import { bps, days, price, shortMint, taxPct, usd } from '@/features/desk/format'
import { RiskBadges } from '@/features/desk/risk-badges'
import { Sourced, walletSaysSource } from '@/features/desk/source-sheet'
import type { FigureSource } from '@steward-pocket/desk'
import { ATTRIBUTION, type ExitRow, type GuardTrailEntry } from '@/features/desk/types'

const GECKOTERMINAL = 'https://www.geckoterminal.com?utm_source=steward&utm_medium=referral'
const COINGECKO_API = 'https://www.coingecko.com/en/api?utm_source=steward&utm_medium=referral'

/**
 * On-chain pools, holders, trades and liquidity follow the CoinGecko attribution
 * guide for GeckoTerminal data: the words "On-chain data provided by" sit next
 * to the official lockup, which links to GeckoTerminal. The hackathon kit also
 * asks for "Data by Coingecko API", with the official wordmark linking to the API.
 * The logo files are the brand-kit originals, unmodified.
 */
export function Attribution() {
  return (
    <View className="gap-3">
      <Pressable accessibilityRole="link" className="flex-row flex-wrap items-center gap-2" onPress={() => void Linking.openURL(GECKOTERMINAL)}>
        <Text className="text-xs text-[#8D9BB5]">On-chain data provided by</Text>
        {/* Official lockup is white on transparent. A dark chip keeps it readable on a light page. */}
        <View className="rounded-md bg-[#0B1120] px-2 py-1">
          <Image accessibilityIgnoresInvertColors resizeMode="contain" source={require('@/assets/attribution/geckoterminal.png')} style={{ height: 22, width: 132 }} />
        </View>
      </Pressable>
      <Pressable accessibilityRole="link" className="flex-row flex-wrap items-center gap-2" onPress={() => void Linking.openURL(COINGECKO_API)}>
        <Text className="text-xs text-[#8D9BB5]">{ATTRIBUTION}</Text>
        <View className="rounded-md bg-[#0B1120] px-2 py-1">
          <Image accessibilityIgnoresInvertColors resizeMode="contain" source={require('@/assets/attribution/coingecko.png')} style={{ height: 18, width: 108 }} />
        </View>
      </Pressable>
    </View>
  )
}

export function ModeBanner({ label, note }: { label: string; note?: string }) {
  return (
    <View className="gap-1 rounded-2xl border border-[#2563EB] bg-[#0F1D3A] px-4 py-3">
      <Text className="text-xs font-bold tracking-wide text-[#5B9BFF]">{label}</Text>
      {note ? <Text className="text-sm leading-5 text-[#EEF2FA]">{note}</Text> : null}
    </View>
  )
}

/**
 * One token: Wallet says, Cash out and days out. A losing row (Cash out in red) gets a Plan exit button
 * when onPlan is given. The read-only wallet lookup leaves it out: it cannot plan someone else's sale.
 */
export function RowCard({ row, onPress, onPlan }: { row: ExitRow; onPress: () => void; onPlan?: () => void }) {
  const haircut = row.haircutBps !== null && row.haircutBps > 50
  return (
    <Pressable accessibilityRole="button" className="gap-3 rounded-2xl bg-[#131C2E] px-4 py-4" onPress={onPress}>
      <View className="flex-row items-center justify-between gap-3">
        <View className="flex-1">
          <Text className="text-lg font-bold text-[#EEF2FA]">
            {row.symbol} {row.harderThanQuote ? '▼' : ''}
          </Text>
          <Text className="text-xs text-[#8D9BB5]">{shortMint(row.mint)}</Text>
        </View>
        <Text className="text-xs text-[#8D9BB5]">
          quote #{row.quoteRank} · exit #{row.exitRank}
        </Text>
      </View>
      <View className="flex-row justify-between">
        <Money label="Wallet says" onPress={onPress} source={walletSaysSource(row.sources?.price)} value={usd(row.quotedUsd)} />
        <Money label="Cash out" onPress={onPress} source={row.sources?.cashOut} tone={haircut ? 'bad' : 'ok'} value={usd(row.realisableUsd)} />
        <Money label="Days out" onPress={onPress} source={row.sources?.candles} value={days(row.daysToExit)} />
      </View>
      <Text className="text-xs text-[#8D9BB5]">
        {row.realisableUsd === null
          ? 'Price only. No pool depth, so Cash out is unknown.'
          : `${row.impactSource === 'jupiter' ? 'Impact from Jupiter' : 'Paper impact from pool reserve'} · Exit cost ${bps(row.haircutBps)}`}
      </Text>
      {row.transferTaxBps ? <Text className="text-xs font-semibold text-[#FBBF24]">Transfer tax {taxPct(row.transferTaxBps)} · already out of Cash out</Text> : null}
      {row.heldBy && row.heldBy.length > 0 ? <Text className="text-xs font-semibold text-[#FBBF24]">Held by guards: {row.heldBy.join(', ')}. A sale waits until the check passes.</Text> : null}
      {row.security !== undefined ? <RiskBadges compact security={row.security} /> : null}
      {haircut && onPlan ? <DeskButton compact label={`Plan exit · ${row.symbol}`} onPress={onPlan} /> : null}
    </Pressable>
  )
}

function Money({
  label,
  value,
  tone = 'plain',
  source,
  onPress,
}: {
  label: string
  value: string
  tone?: 'plain' | 'ok' | 'bad'
  source?: FigureSource
  onPress?: () => void
}) {
  const color = tone === 'bad' ? 'text-[#F87171]' : tone === 'ok' ? 'text-[#34D399]' : 'text-[#EEF2FA]'
  return (
    <Sourced className="gap-1" label={label} onPress={onPress} source={source}>
      <Text className="text-xs text-[#8D9BB5]">{label}</Text>
      <Text className={`text-base font-semibold ${color}`}>{value}</Text>
    </Sourced>
  )
}

export function Stat({ label, value, source }: { label: string; value: string; source?: FigureSource }) {
  return (
    <Sourced className="min-w-[30%] flex-1 gap-1 rounded-xl bg-[#131C2E] px-3 py-3" label={label} source={source}>
      <Text className="text-xs text-[#8D9BB5]">{label}</Text>
      <Text className="text-base font-semibold text-[#EEF2FA]">{value}</Text>
    </Sourced>
  )
}

const LAMP = {
  pass: { label: 'Pass', dot: 'bg-[#34D399]', text: 'text-[#34D399]' },
  stop: { label: 'Stop', dot: 'bg-[#F87171]', text: 'text-[#F87171]' },
  // A check that could not run is grey, never green: it did not pass.
  unavailable: { label: 'Could not check', dot: 'bg-[#8D9BB5]', text: 'text-[#8D9BB5]' },
} as const

export function GuardList({ trail }: { trail: GuardTrailEntry[] }) {
  return (
    <View className="gap-2">
      {trail.map((entry) => {
        const lamp = LAMP[entry.unavailable ? 'unavailable' : entry.pass ? 'pass' : 'stop']
        return (
          <View
            accessible
            accessibilityLabel={`${lamp.label}, ${entry.guard}. ${entry.detail}`}
            className="flex-row gap-3 rounded-xl bg-[#131C2E] px-3 py-2"
            key={entry.guard}
          >
            <View className={`mt-1.5 h-2.5 w-2.5 rounded-full ${lamp.dot}`} />
            <View className="flex-1">
              <Text className={`text-sm font-semibold ${lamp.text}`}>
                {lamp.label} · {entry.guard}
              </Text>
              <Text className="text-sm leading-5 text-[#EEF2FA]">{entry.detail}</Text>
            </View>
          </View>
        )
      })}
    </View>
  )
}

export function DeskButton({
  label,
  onPress,
  disabled,
  tone = 'primary',
  compact = false,
}: {
  label: string
  onPress: () => void
  disabled?: boolean
  tone?: 'primary' | 'ghost' | 'onDark'
  /** A smaller button that shares a row with others. */
  compact?: boolean
}) {
  const filled = tone === 'primary'
  const labelColor = filled ? 'text-white' : 'text-[#EEF2FA]'
  const size = compact ? 'min-h-11 flex-1 justify-center rounded-xl px-3 py-2' : 'rounded-2xl px-4 py-4'
  return (
    <Pressable
      accessibilityRole="button"
      className={`items-center ${size} ${filled ? 'bg-[#2563EB]' : 'border border-[#2A3852] bg-transparent'} ${disabled ? 'opacity-50' : ''}`}
      disabled={disabled}
      onPress={onPress}
    >
      <Text className={`${compact ? 'text-sm' : 'text-base'} font-bold ${labelColor}`}>{label}</Text>
    </Pressable>
  )
}

export function priceText(value: number) {
  return price(value)
}
