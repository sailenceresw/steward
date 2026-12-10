import { useFocusEffect } from 'expo-router'
import { useCallback, useState } from 'react'
import { Linking, Share, Text, View } from 'react-native'
import { tokenAmount } from '@/features/desk/format'
import { readHistory, type HistoryEntry } from '@/features/desk/local-store'
import { Attribution, DeskButton } from '@/features/desk/ui'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'
import { ellipsify } from '@/features/wallet/util/ellipsify'

function explorer(signature: string, paper: boolean) {
  const cluster = paper ? '?cluster=devnet' : ''
  return `https://solscan.io/tx/${signature}${cluster}`
}

function card(entry: HistoryEntry) {
  const saved = entry.savedUsd !== null && entry.savedUsd > 0 ? ` About $${entry.savedUsd.toFixed(2)} less impact than folding this chunk into one sale.` : ''
  const value = entry.usd !== null ? `$${entry.usd.toFixed(2)}` : 'value not recorded'
  return `${entry.symbol} ${tokenAmount(entry.tokens)} tokens, ${value}.${entry.paper ? ' Devnet memo, not a swap.' : ''}${saved}`
}

export function HistoryScreen() {
  const [rows, setRows] = useState(readHistory)
  const [shared, setShared] = useState<string | null>(null)
  useFocusEffect(useCallback(() => {
    setRows(readHistory())
  }, []))

  return (
    <ShellUiPage contentContainerClassName="pb-8">
      <View className="gap-2">
        <Text className="text-3xl font-bold text-[#EEF2FA]">History</Text>
        <Text className="text-base leading-6 text-[#8D9BB5]">Signed memos and swaps stay on this phone. USD is the quote at the moment you signed.</Text>
      </View>
      {rows.length === 0 ? <Text className="text-base text-[#EEF2FA]">Nothing signed yet.</Text> : null}
      {rows.map((entry) => (
        <View key={entry.id} className="gap-2 rounded-2xl bg-[#131C2E] px-4 py-4">
          <Text className="text-lg font-bold text-[#EEF2FA]">{entry.symbol}</Text>
          <Text className="text-sm leading-5 text-[#EEF2FA]">{card(entry)}</Text>
          <Text className="text-xs text-[#8D9BB5]">{new Date(entry.at).toLocaleString()} · {entry.paper ? 'Paper memo' : 'Swap'}{entry.chunkIndex !== null ? ` · chunk ${(entry.chunkIndex ?? 0) + 1} of ${entry.chunks}` : ''}</Text>
          {entry.gainGbp !== null ? <Text className="text-xs text-[#8D9BB5]">Recorded gain £{entry.gainGbp.toFixed(0)}. Estimate, not tax advice.</Text> : null}
          <Text className="text-xs text-[#5B9BFF]" onPress={() => void Linking.openURL(explorer(entry.signature, entry.paper))}>
            {ellipsify(entry.signature, 8)} on Solscan
          </Text>
          <DeskButton
            label="Share"
            onPress={() => {
              void Share.share({ message: `${card(entry)}\n${explorer(entry.signature, entry.paper)}` }).then(() => setShared(entry.id))
            }}
            tone="onDark"
          />
        </View>
      ))}
      {shared ? <Text className="text-sm text-[#8D9BB5]">Share sheet opened.</Text> : null}
      <Attribution />
    </ShellUiPage>
  )
}
