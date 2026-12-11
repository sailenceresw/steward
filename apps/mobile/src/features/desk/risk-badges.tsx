import { securityChips, type ChipState, type TokenSecurity } from '@steward-pocket/desk'
import { Text, View } from 'react-native'

const TONE: Record<ChipState, { box: string; text: string; mark: string }> = {
  risk: { box: 'border-[#F87171] bg-[#3A1820]', text: 'text-[#F87171]', mark: '!' },
  unknown: { box: 'border-[#3A465E] bg-[#1A2336]', text: 'text-[#8D9BB5]', mark: '?' },
  clear: { box: 'border-[#34D399] bg-[#0F2A22]', text: 'text-[#34D399]', mark: '✓' },
}

/**
 * Mint authority, freeze authority and honeypot as chips: red for a live risk, grey when unknown, green
 * only when CoinGecko says cleared. Each chip carries a mark as well as a colour, so it reads without colour.
 */
export function RiskBadges({ security, compact = false }: { security: TokenSecurity | null | undefined; compact?: boolean }) {
  return (
    <View className="flex-row flex-wrap gap-2">
      {securityChips(security).map((chip) => {
        const tone = TONE[chip.state]
        return (
          <View
            accessibilityLabel={chip.label}
            className={`flex-row items-center gap-1 rounded-full border ${tone.box} ${compact ? 'px-2 py-0.5' : 'px-3 py-1'}`}
            key={chip.key}
          >
            <Text className={`${compact ? 'text-xs' : 'text-sm'} font-bold ${tone.text}`}>{tone.mark}</Text>
            <Text className={`${compact ? 'text-xs' : 'text-sm'} font-semibold ${tone.text}`}>{chip.label}</Text>
          </View>
        )
      })}
    </View>
  )
}
