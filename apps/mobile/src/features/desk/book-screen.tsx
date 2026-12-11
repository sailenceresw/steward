import type { Address } from '@solana/kit'
import type { ExitCause } from '@steward-pocket/desk'
import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native'
import { ClusterUiSelect } from '@/features/cluster/ui/cluster-ui-select'
import { fetchBook, requestDevnetDrip } from '@/features/desk/api'
import { CAUSE_LABEL, ExitCostBreakdown, rowsForCause } from '@/features/desk/exit-cost-breakdown'
import { ExitCostHeadline } from '@/features/desk/exit-cost-headline'
import { SAMPLE_WALLET, useOpenAddress } from '@/features/desk/lookup'
import { airdropDevnetSol } from '@/features/desk/sign-tranche'
import { Attribution, DeskButton, ModeBanner, RowCard } from '@/features/desk/ui'
import type { UnpricedHolding } from '@/features/desk/types'
import { useDesk } from '@/features/desk/use-desk'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'
import { useGetPrimarySkrDomain } from '@/features/wallet/data-access/use-get-primary-skr-domain'
import { WalletUiConnectButton } from '@/features/wallet/ui/wallet-ui-connect-button'
import { ellipsify } from '@/features/wallet/util/ellipsify'
import { tokenAmount } from '@/features/desk/format'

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

function SeekerName({ address }: { address: Address }) {
  const domain = useGetPrimarySkrDomain(address)
  if (domain.isLoading) return null
  if (domain.isError) {
    return <Text className="text-xs leading-5 text-[#8D9BB5]">.skr names are read on mainnet. This lookup did not finish, and the rest of the app still works.</Text>
  }
  if (!domain.data) {
    return <Text className="text-xs leading-5 text-[#8D9BB5]">No .skr name on this wallet. A Seeker name shows here when the wallet holds one on mainnet.</Text>
  }
  const name = domain.data.endsWith('.skr') ? domain.data : `${domain.data}.skr`
  return <Text className="text-sm font-semibold text-[#5B9BFF]">{name}</Text>
}

export function BookScreen() {
  const desk = useDesk()
  const router = useRouter()
  const [airdropNote, setAirdropNote] = useState<string | null>(null)
  const [airdropBusy, setAirdropBusy] = useState(false)
  const [pasted, setPasted] = useState('')
  const [cause, setCause] = useState<ExitCause | null>(null)
  const lookup = useOpenAddress('That is not a Solana wallet or token address.')
  const book = useQuery({
    enabled: !!desk.account,
    queryFn: () => fetchBook(desk.apiUrl, desk.account!.address, desk.mode, desk.cluster),
    queryKey: ['book', desk.apiUrl, desk.account?.address, desk.mode, desk.cluster],
  })
  // A cause tapped in the Exit cost breakdown narrows the list to the tokens behind it.
  const shownRows = book.data ? (cause ? rowsForCause(book.data.rows, cause) : book.data.rows) : []

  async function airdrop() {
    if (!desk.account) return
    setAirdropBusy(true)
    setAirdropNote(null)
    // The proxy drip comes first: public devnet faucets refused airdrops on 7 Dec 2026.
    // The public endpoints stay as a fallback for a self-hosted proxy without a drip key.
    let dripError = ''
    try {
      const drip = await requestDevnetDrip(desk.apiUrl, desk.account.address)
      setAirdropNote(
        drip.sent && drip.signature
          ? `0.01 devnet SOL sent. That pays for about 2,000 memos. ${ellipsify(drip.signature, 8)}`
          : drip.reason ?? 'This wallet can already pay the memo fee.',
      )
      setAirdropBusy(false)
      return
    } catch (err) {
      dripError = err instanceof Error ? err.message : 'Devnet drip failed'
    }
    try {
      const signature = await airdropDevnetSol(desk.client, desk.account.address)
      setAirdropNote(`Devnet SOL requested. ${ellipsify(signature, 8)}`)
    } catch (err) {
      setAirdropNote(`${dripError} ${err instanceof Error ? err.message : 'Airdrop failed'}`.trim())
    } finally {
      setAirdropBusy(false)
    }
  }

  return (
    <ShellUiPage contentContainerClassName="pb-8">
      <View className="gap-2">
        <Text className="text-xs font-bold tracking-wide text-[#5B9BFF]">STEWARD · FOR SEEKER</Text>
        <Text className="text-3xl font-bold text-[#EEF2FA]">What it really sells for</Text>
        <Text className="text-base leading-6 text-[#8D9BB5]">
          Wallet says is your balance at the pool price. Cash out is what one swap of each position brings after impact and transfer tax. The gap is the Exit cost.
        </Text>
      </View>
      {book.data ? (
        <ExitCostHeadline onPlan={(row) => router.push({ pathname: '/plan', params: { mint: row.mint, symbol: row.symbol } })} rows={book.data.rows} />
      ) : null}
      {book.data ? <ExitCostBreakdown onSelect={setCause} rows={book.data.rows} selected={cause} /> : null}
      <ClusterUiSelect contentWidth={280} triggerClassName="min-w-36 rounded-xl px-3 py-2" />
      {desk.account ? <SeekerName address={desk.account.address} /> : null}
      {desk.account ? (
        <Text selectable className="text-xs text-[#8D9BB5]">
          {desk.account.address}
        </Text>
      ) : null}
      {desk.account ? (
        // Once connected, Portfolio had no wallet control at all, so there was no way
        // to disconnect or switch to another wallet without clearing app data.
        <DeskButton label="Disconnect wallet" onPress={() => void desk.disconnect().catch(() => undefined)} tone="ghost" />
      ) : null}
      {desk.account ? (
        <ModeBanner
          label={book.data?.label ?? (desk.mode === 'judge' ? 'JUDGE MODE · DEVNET' : 'MAINNET')}
          note={
            book.data?.note ??
            (desk.mode === 'judge'
              ? 'Paper positions and paper fills. The wallet signature is a real devnet memo. Jupiter has no devnet.'
              : 'Live balances. Each tranche is a Jupiter swap you sign yourself.')
          }
        />
      ) : (
        <View className="gap-4">
          <ModeBanner
            label="CONNECT A WALLET"
            note="Use the Fake Wallet, Phantom, or Solflare on devnet. Connect, then request devnet SOL so a tranche can be signed. MetaMask Mobile does not speak Mobile Wallet Adapter, so it will not appear here."
          />
          <WalletUiConnectButton connect={desk.connect} size="lg">
            Connect wallet
          </WalletUiConnectButton>
          <View className="gap-3 rounded-2xl bg-[#131C2E] px-4 py-4">
            <Text className="text-base font-semibold text-[#EEF2FA]">Or look at any wallet first</Text>
            <Text className="text-sm leading-5 text-[#8D9BB5]">Read-only. Steward shows every token, what it would really sell for, and the days to exit. Signing still needs a connected wallet.</Text>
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
            <DeskButton disabled={lookup.busy || !pasted.trim()} label={lookup.busy ? 'Looking up…' : 'Look up'} onPress={() => void lookup.open(pasted)} />
            {SAMPLE_WALLET ? <DeskButton disabled={lookup.busy} label="Try sample wallet" onPress={() => void lookup.open(SAMPLE_WALLET)} tone="ghost" /> : null}
            {lookup.error ? <Text className="text-sm leading-5 text-[#F87171]">{lookup.error}</Text> : null}
          </View>
        </View>
      )}
      {desk.account && desk.cluster === 'devnet' ? (
        <DeskButton disabled={airdropBusy} label={airdropBusy ? 'Getting devnet SOL…' : 'Get devnet SOL for the fee'} onPress={airdrop} tone="ghost" />
      ) : null}
      <View className="flex-row flex-wrap gap-2">
        <DeskButton label="Exit rank" onPress={() => router.push('/ladder')} tone="ghost" />
        <DeskButton label="Scan" onPress={() => router.push('/scan')} tone="ghost" />
        <DeskButton label="Clean up dust" onPress={() => router.push('/cleanup')} tone="ghost" />
      </View>
      {airdropNote ? <Text className="text-sm leading-5 text-[#EEF2FA]">{airdropNote}</Text> : null}
      {book.isLoading ? (
        <View className="items-center gap-2 py-6">
          <ActivityIndicator color="#5B9BFF" />
          <Text className="text-sm text-[#8D9BB5]">Reading balances and CoinGecko pools</Text>
        </View>
      ) : null}
      {book.error ? <Text className="text-sm leading-5 text-[#F87171]">{book.error.message} Proxy: {desk.apiUrl}</Text> : null}
      {book.data && book.data.rows.length === 0 && (book.data.unpriced?.length ?? 0) === 0 && !book.isLoading ? (
        <Text className="text-base leading-6 text-[#EEF2FA]">This wallet has no token balances to show.</Text>
      ) : null}
      {cause ? (
        <View className="flex-row items-center justify-between gap-3 rounded-xl bg-[#1E2A44] px-4 py-3">
          <Text className="flex-1 text-sm text-[#EEF2FA]">
            Showing {shownRows.length} {shownRows.length === 1 ? 'token' : 'tokens'} with {CAUSE_LABEL[cause].toLowerCase()}
          </Text>
          <Pressable accessibilityRole="button" hitSlop={8} onPress={() => setCause(null)}>
            <Text className="text-sm font-semibold text-[#5B9BFF]">Show all</Text>
          </Pressable>
        </View>
      ) : null}
      {shownRows.map((row) => (
        <RowCard key={row.mint} onPlan={() => router.push({ pathname: '/plan', params: { mint: row.mint, symbol: row.symbol } })} onPress={() => router.push({ pathname: '/token/[mint]', params: { mint: row.mint } })} row={row} />
      ))}
      {cause ? null : book.data?.unpriced?.map((row) => (
        <UnpricedCard key={`${row.program}-${row.mint}`} onPress={() => router.push({ pathname: '/token/[mint]', params: { mint: row.mint } })} row={row} />
      ))}
      {book.data?.budget ? (
        <Text className="text-xs text-[#8D9BB5]">
          {book.data.budget.perk
            ? 'Genesis perk: this wallet skips the shared daily CoinGecko budget.'
            : `Shared CoinGecko budget ${book.data.budget.used}/${book.data.budget.limit} today.`}
        </Text>
      ) : null}
      <Attribution />
    </ShellUiPage>
  )
}
