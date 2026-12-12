import { useFocusEffect, useRouter } from 'expo-router'
import { useCallback, useState } from 'react'
import { Linking, Share, Text, View } from 'react-native'
import { tokenAmount, usd } from '@/features/desk/format'
import { readExits, readHistory, type HistoryEntry } from '@/features/desk/local-store'
import { Attribution, DeskButton } from '@/features/desk/ui'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'
import { ellipsify } from '@/features/wallet/util/ellipsify'

function explorer(signature: string, paper: boolean) {
  const cluster = paper ? '?cluster=devnet' : ''
  return `https://solscan.io/tx/${signature}${cluster}`
}

function card(entry: HistoryEntry) {
  const saved = entry.savedUsd !== null && entry.savedUsd > 0 ? ` About ${usd(entry.savedUsd)} less impact than folding this chunk into one sale.` : ''
  const value = entry.usd !== null ? usd(entry.usd) : 'value not recorded'
  return `${entry.symbol} ${tokenAmount(entry.tokens)} tokens, ${value}.${entry.paper ? ' Devnet memo, not a swap.' : ''}${saved}`
}

export function HistoryScreen() {
  const router = useRouter()
  const [rows, setRows] = useState(readHistory)
  const [exits, setExits] = useState(readExits)
  const [shared, setShared] = useState<string | null>(null)
  useFocusEffect(useCallback(() => {
    setRows(readHistory())
    setExits(readExits())
  }, []))

  return (
    <ShellUiPage contentContainerClassName="pb-8">
      <View className="gap-2">
        <Text className="text-base leading-6 text-[#8D9BB5]">The exits you armed and the sales you signed, kept on this phone. USD is the quote at the moment you signed.</Text>
      </View>
      {rows.length === 0 && exits.length === 0 ? (
        <View className="gap-3 rounded-2xl bg-[#131C2E] px-4 py-4">
          <Text className="text-lg font-bold text-[#EEF2FA]">Nothing here yet</Text>
          <Text className="text-sm leading-5 text-[#8D9BB5]">
            Press Plan exit on a token in Portfolio and arm it. The exit shows here at once, and each sale is added when you sign it in your wallet.
          </Text>
          <DeskButton label="Go to Portfolio" onPress={() => router.navigate('/')} />
        </View>
      ) : null}
      {exits.length ? <Text className="text-lg font-bold text-[#EEF2FA]">Exits armed</Text> : null}
      {exits.map((exit) => (
        <View key={exit.id} className="gap-2 rounded-2xl bg-[#131C2E] px-4 py-4">
          <Text className="text-lg font-bold text-[#EEF2FA]">{exit.symbol}</Text>
          <Text className="text-sm leading-5 text-[#EEF2FA]">{exit.rule}</Text>
          <Text className="text-xs text-[#8D9BB5]">{new Date(exit.at).toLocaleString()} · {exit.paper ? 'Paper exit' : 'Mainnet exit'}</Text>
          <DeskButton label="Open exit" onPress={() => router.push({ pathname: '/run/[id]', params: { id: exit.id } }, { withAnchor: true })} tone="onDark" />
        </View>
      ))}
      {exits.length ? <Text className="text-lg font-bold text-[#EEF2FA]">Sales signed</Text> : null}
      {exits.length && rows.length === 0 ? <Text className="text-sm leading-5 text-[#8D9BB5]">None yet. A sale is added when you sign it in your wallet.</Text> : null}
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
