import type { ExitCause } from '@steward-pocket/desk'
import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native'
import { ClusterUiSelect } from '@/features/cluster/ui/cluster-ui-select'
import { fetchBook } from '@/features/desk/api'
import { CAUSE_LABEL, ExitCostBreakdown, rowsForCause } from '@/features/desk/exit-cost-breakdown'
import { ExitCostHeadline } from '@/features/desk/exit-cost-headline'
import { tokenAmount } from '@/features/desk/format'
import { SAMPLE_WALLET, useOpenAddress } from '@/features/desk/lookup'
import type { UnpricedHolding } from '@/features/desk/types'
import { Attribution, DeskButton, ModeBanner, RowCard } from '@/features/desk/ui'
import { useDesk } from '@/features/desk/use-desk'
import { WalletStrip } from '@/features/desk/wallet-strip'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'
import { WalletUiConnectButton } from '@/features/wallet/ui/wallet-ui-connect-button'

export function UnpricedCard({ row, onPress }: { row: UnpricedHolding; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" className="gap-1 rounded-2xl border border-[#2A3852] bg-[#131C2E] px-4 py-4" onPress={onPress}>
      <Text className="text-lg font-bold text-[#EEF2FA]">{row.symbol}</Text>
      <Text className="text-sm text-[#8D9BB5]">
        {tokenAmount(row.balanceTokens)} tokens · {row.program === 'token-2022' ? 'Token-2022' : row.program === 'native' ? 'Native SOL' : 'SPL'}
      </Text>
      <Text className="text-sm leading-5 text-[#FBBF24]">No market data. {row.reason}</Text>
    </Pressable>
  )
}

/** Before a wallet is connected: what Steward is for, Connect, and a read-only look at any wallet. */
function ConnectFirst() {
  const desk = useDesk()
  const router = useRouter()
  const [pasted, setPasted] = useState('')
  const lookup = useOpenAddress('That is not a Solana wallet or token address.')
  return (
    <View className="gap-6">
      <View className="gap-2">
        <Text className="text-3xl font-bold text-[#EEF2FA]">Know when to get out.</Text>
        <Text className="text-base leading-6 text-[#8D9BB5]">Know what you can really sell. Then sell it safely.</Text>
      </View>
      <View className="gap-3">
        <WalletUiConnectButton connect={desk.connect} size="lg">
          Connect wallet
        </WalletUiConnectButton>
        <View className="flex-row items-center justify-between gap-3">
          <Text className="flex-1 text-sm leading-5 text-[#8D9BB5]">
            {desk.cluster === 'devnet' ? 'On devnet every sale is paper. Nothing real is sold.' : 'On mainnet you sign each real sale yourself.'}
          </Text>
          <ClusterUiSelect contentWidth={280} triggerClassName="min-w-32 rounded-xl px-3 py-2" />
        </View>
        <Text className="text-xs leading-5 text-[#8D9BB5]">
          Works with Phantom, Solflare and other wallets that support Solana Mobile Wallet Adapter. MetaMask Mobile does not support it.
        </Text>
      </View>
      <View className="gap-3 rounded-2xl bg-[#131C2E] px-4 py-4">
        <Text className="text-base font-semibold text-[#EEF2FA]">Or look at any wallet first</Text>
        <Text className="text-sm leading-5 text-[#8D9BB5]">See every token in it and what it would really sell for. Read-only: nothing can be signed.</Text>
        <TextInput
          autoCapitalize="none"
          autoCorrect={false}
          className="rounded-xl bg-[#0B1120] px-4 py-3 text-base text-[#EEF2FA]"
          onChangeText={setPasted}
          onSubmitEditing={() => void lookup.open(pasted)}
          placeholder="Paste a wallet address"
          placeholderTextColor="#64748B"
          value={pasted}
        />
        <View className="flex-row gap-2">
          <DeskButton compact disabled={lookup.busy || !pasted.trim()} label={lookup.busy ? 'Looking up…' : 'Look up'} onPress={() => void lookup.open(pasted)} />
          <DeskButton compact label="Scan a QR" onPress={() => router.push('/scan')} tone="ghost" />
        </View>
        {SAMPLE_WALLET ? <DeskButton disabled={lookup.busy} label="Try sample wallet" onPress={() => void lookup.open(SAMPLE_WALLET)} tone="ghost" /> : null}
        {lookup.error ? <Text className="text-sm leading-5 text-[#F87171]">{lookup.error}</Text> : null}
      </View>
    </View>
  )
}

/** Portfolio: the Exit cost first, then the tokens behind it. Wallet controls fold into one line. */
export function BookScreen() {
  const desk = useDesk()
  const router = useRouter()
  const [cause, setCause] = useState<ExitCause | null>(null)
  const book = useQuery({
    enabled: !!desk.account,
    queryFn: () => fetchBook(desk.apiUrl, desk.account!.address, desk.mode, desk.cluster),
    queryKey: ['book', desk.apiUrl, desk.account?.address, desk.mode, desk.cluster],
  })

  if (!desk.account) {
    return (
      <ShellUiPage contentContainerClassName="pb-8">
        <ConnectFirst />
        <Attribution />
      </ShellUiPage>
    )
  }

  // A cause tapped in the Exit cost breakdown narrows the list to the tokens behind it.
  const shownRows = book.data ? (cause ? rowsForCause(book.data.rows, cause) : book.data.rows) : []
  const unpriced = book.data?.unpriced ?? []
  const count = (book.data?.rows.length ?? 0) + unpriced.length

  return (
    <ShellUiPage contentContainerClassName="pb-8" onRefresh={() => void book.refetch()} refreshing={book.isRefetching}>
      <WalletStrip address={desk.account.address} />
      {desk.mode === 'judge' ? (
        <ModeBanner label={book.data?.label ?? 'JUDGE MODE · PAPER PORTFOLIO'} note="The priced tokens below are examples, not your holdings. Nothing real is sold." />
      ) : null}
      {book.isLoading ? (
        <View className="items-center gap-2 py-6">
          <ActivityIndicator color="#5B9BFF" />
          <Text className="text-sm text-[#8D9BB5]">Reading balances and CoinGecko pools</Text>
        </View>
      ) : null}
      {book.error ? (
        <View className="gap-3 rounded-2xl bg-[#131C2E] px-4 py-4">
          <Text className="text-sm leading-5 text-[#F87171]">{book.error.message}</Text>
          <DeskButton disabled={book.isFetching} label="Try again" onPress={() => void book.refetch()} tone="ghost" />
        </View>
      ) : null}
      {book.data ? (
        <ExitCostHeadline onPlan={(row) => router.push({ pathname: '/plan', params: { mint: row.mint, symbol: row.symbol } })} rows={book.data.rows} />
      ) : null}
      {book.data ? <ExitCostBreakdown onSelect={setCause} rows={book.data.rows} selected={cause} /> : null}
      <View className="flex-row gap-2">
        <DeskButton compact label="Exit rank" onPress={() => router.push('/ladder')} tone="ghost" />
        <DeskButton compact label="Scan" onPress={() => router.push('/scan')} tone="ghost" />
        <DeskButton compact label="Clean up" onPress={() => router.push('/cleanup')} tone="ghost" />
      </View>
      {book.data && count === 0 ? <Text className="text-base leading-6 text-[#EEF2FA]">This wallet has no token balances to show.</Text> : null}
      {count > 0 ? (
        <View className="flex-row items-center justify-between gap-3">
          <Text className="flex-1 text-xl font-bold text-[#EEF2FA]">
            {cause ? `${shownRows.length} ${shownRows.length === 1 ? 'token' : 'tokens'} · ${CAUSE_LABEL[cause].toLowerCase()}` : `Your tokens · ${count}`}
          </Text>
          {cause ? (
            <Pressable accessibilityRole="button" hitSlop={12} onPress={() => setCause(null)}>
              <Text className="text-base font-semibold text-[#5B9BFF]">Show all</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      {shownRows.map((row) => (
        <RowCard key={row.mint} onPlan={() => router.push({ pathname: '/plan', params: { mint: row.mint, symbol: row.symbol } })} onPress={() => router.push({ pathname: '/token/[mint]', params: { mint: row.mint } })} row={row} />
      ))}
      {cause ? null : unpriced.map((row) => (
        <UnpricedCard key={`${row.program}-${row.mint}`} onPress={() => router.push({ pathname: '/token/[mint]', params: { mint: row.mint } })} row={row} />
      ))}
      {book.data?.budget?.perk ? <Text className="text-xs text-[#8D9BB5]">Genesis perk: this wallet skips the shared daily CoinGecko budget.</Text> : null}
      <Attribution />
    </ShellUiPage>
  )
}
