import type { FigureSource } from '@steward-pocket/desk'
import { useState, type ReactNode } from 'react'
import { Modal, Pressable, Text, View } from 'react-native'

/** CoinGecko's brand green. Used only for CoinGecko attribution, never as Steward's own colour. */
const GECKO_GREEN = '#4BCC00'

function fetchedText(at: string | null): string {
  if (!at) return 'Not recorded'
  const ms = Date.parse(at)
  if (!Number.isFinite(ms)) return 'Not recorded'
  const minutes = Math.max(0, Math.round((Date.now() - ms) / 60_000))
  const ago = minutes < 1 ? 'just now' : minutes < 60 ? `${minutes} min ago` : `${Math.round(minutes / 60)} h ago`
  return `${new Date(ms).toISOString().slice(11, 16)} UTC, ${ago}`
}

function Field({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <View className="gap-1">
      <Text className="text-xs font-bold tracking-wide text-[#8D9BB5]">{label}</Text>
      <Text className={`text-sm leading-5 text-[#EEF2FA] ${mono ? 'font-mono' : ''}`} selectable>
        {value}
      </Text>
    </View>
  )
}

function SourceSheet({ label, source, onClose }: { label: string; source: FigureSource; onClose: () => void }) {
  const gecko = source.provider === 'CoinGecko'
  return (
    <Modal animationType="slide" onRequestClose={onClose} transparent visible>
      <Pressable accessibilityLabel="Close" className="flex-1 bg-black/60" onPress={onClose} />
      <View className="gap-4 rounded-t-3xl bg-[#131C2E] px-5 pb-10 pt-5">
        <Text className="text-xs font-bold tracking-wide text-[#8D9BB5]">WHERE THIS NUMBER COMES FROM</Text>
        <Text className="text-2xl font-bold text-[#EEF2FA]">{label}</Text>
        <View className="flex-row items-center gap-2">
          <View className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: gecko ? GECKO_GREEN : '#5B9BFF' }} />
          <Text className="text-base font-semibold" style={{ color: gecko ? GECKO_GREEN : '#5B9BFF' }}>
            {gecko ? 'Data from CoinGecko API' : source.provider}
          </Text>
        </View>
        <Field label="ENDPOINT" mono value={source.endpoint} />
        <Field label="POOL" mono value={source.pool ?? 'No single pool'} />
        <Field label="FETCHED" value={fetchedText(source.fetchedAt)} />
        {source.note ? <Text className="text-sm leading-5 text-[#8D9BB5]">{source.note}</Text> : null}
        <Pressable accessibilityRole="button" className="items-center rounded-2xl border border-[#2A3852] px-4 py-4" onPress={onClose}>
          <Text className="text-base font-semibold text-[#EEF2FA]">Close</Text>
        </Pressable>
      </View>
    </Modal>
  )
}

/**
 * Wraps a figure so a long-press opens its source sheet. Without a source it renders the figure
 * unchanged, so a row from an older server or a sample row loses nothing. onPress passes a tap
 * through, for figures that sit inside a tappable card.
 */
export function Sourced({
  label,
  source,
  children,
  onPress,
  className,
}: {
  label: string
  source: FigureSource | undefined
  children: ReactNode
  onPress?: () => void
  className?: string
}) {
  const [open, setOpen] = useState(false)
  if (!source) {
    return onPress ? (
      <Pressable className={className} onPress={onPress}>
        {children}
      </Pressable>
    ) : (
      <View className={className}>{children}</View>
    )
  }
  return (
    <>
      <Pressable
        accessibilityHint="Long-press to see where this number comes from"
        className={className}
        delayLongPress={350}
        onLongPress={() => setOpen(true)}
        onPress={onPress}
      >
        {children}
      </Pressable>
      {open ? <SourceSheet label={label} onClose={() => setOpen(false)} source={source} /> : null}
    </>
  )
}

/** Wallet says is the balance times the price, so its source is the price's, with that said. */
export function walletSaysSource(source: FigureSource | undefined): FigureSource | undefined {
  return source ? { ...source, note: `Wallet says is the balance times this price. ${source.note ?? ''}`.trim() } : undefined
}
