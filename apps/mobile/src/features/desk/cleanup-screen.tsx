import { useState } from 'react'
import { Text, View } from 'react-native'
import { fetchWatch } from '@/features/desk/api'
import { closeDust, createDemoDust, fetchMintDecimals, fetchTokenAccountRent, fetchTokenAccounts, parseDustAccount, type DustRow } from '@/features/desk/cleanup-tx'
import { Attribution, DeskButton, ModeBanner } from '@/features/desk/ui'
import { useDesk } from '@/features/desk/use-desk'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'

const KIND_LABEL: Record<DustRow['kind'], string> = { dust: 'Dust', empty: 'Empty', skip: 'Skipped', valued: 'Has value' }

const RPC = { devnet: 'https://api.devnet.solana.com', mainnet: 'https://api.mainnet-beta.solana.com' }

export function CleanupScreen() {
  const desk = useDesk()
  const [rows, setRows] = useState<DustRow[]>([])
  const [picked, setPicked] = useState<Record<string, boolean>>({})
  const [confirmValue, setConfirmValue] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function load() {
    if (!desk.account) return
    setBusy(true)
    setNote(null)
    try {
      const url = RPC[desk.cluster]
      const accounts = await fetchTokenAccounts(url, desk.account.address)
      const mints = [...new Set(accounts.map((account) => parseDustAccount(account.pubkey, account.data, account.program, null, 0)?.mint).filter((mint): mint is string => !!mint))]
      const [prices, decimals, rent165] = await Promise.all([
        mints.length ? fetchWatch(desk.apiUrl, mints).catch(() => ({ rows: [] as { mint: string; priceUsd: number | null }[] })) : Promise.resolve({ rows: [] as { mint: string; priceUsd: number | null }[] }),
        fetchMintDecimals(url, mints),
        fetchTokenAccountRent(url),
      ])
      const next = accounts
        .map((account) => {
          const mint = parseDustAccount(account.pubkey, account.data, account.program, null, 0)?.mint
          const quote = prices.rows.find((row) => row.mint === mint)
          return parseDustAccount(account.pubkey, account.data, account.program, quote?.priceUsd ?? null, mint ? decimals[mint] ?? 0 : 0, rent165)
        })
        .filter((row): row is DustRow => !!row)
      setRows(next)
      setPicked({})
      if (!next.length) setNote('No token accounts in this wallet.')
    } catch (err) {
      setNote(err instanceof Error ? err.message : 'Could not read accounts')
    } finally {
      setBusy(false)
    }
  }

  const selected = rows.filter((row) => picked[row.address] && row.kind !== 'skip')
  const needsConfirm = selected.some((row) => row.kind === 'valued')
  const rent = selected.reduce((sum, row) => sum + row.rentSol, 0)

  async function closeSelected() {
    if (!desk.account || !selected.length) return
    if (needsConfirm && !confirmValue) {
      setNote('Some selected accounts are above the dust line or have no price and a balance of at least 1 token. Turn on the confirm switch first.')
      return
    }
    setBusy(true)
    try {
      const signatures = await closeDust(desk.client, desk.account.address, desk.getTransactionSigner, selected)
      setNote(`Closed ${selected.length} account${selected.length === 1 ? '' : 's'}. ${signatures.length} transaction${signatures.length === 1 ? '' : 's'}. Rent returns to the wallet when the network confirms.`)
      setPicked({})
    } catch (err) {
      setNote(err instanceof Error ? err.message : 'The close was not signed')
    } finally {
      setBusy(false)
    }
  }

  async function demo() {
    if (!desk.account) return
    if (desk.cluster !== 'devnet') {
      setNote('The demo mint is devnet only.')
      return
    }
    setBusy(true)
    try {
      const signature = await createDemoDust(desk.client, desk.account.address, desk.getTransactionSigner, RPC.devnet)
      setNote(`Demo account created. ${signature.slice(0, 8)}… Refresh the list, then close it to take the rent back.`)
    } catch (err) {
      setNote(err instanceof Error ? err.message : 'Could not create the demo account')
    } finally {
      setBusy(false)
    }
  }

  return (
    <ShellUiPage contentContainerClassName="pb-8">
      <ModeBanner label="DUST ONLY UNLESS YOU CONFIRM" note="Empty accounts and balances under $0.05 can be burned and closed. Token-2022 accounts with extensions are skipped, because a close would fail. Frozen accounts are skipped too." />
      <Text className="text-base leading-6 text-[#8D9BB5]">Closing an empty account returns the rent it holds (about 0.002 SOL on mainnet, less on devnet). Up to four accounts go in one transaction.</Text>
      {!desk.account ? <Text className="text-base text-[#EEF2FA]">Connect a wallet on the Portfolio tab.</Text> : null}
      <DeskButton disabled={busy || !desk.account} label={busy ? 'Working…' : 'Read token accounts'} onPress={() => void load()} />
      {desk.cluster === 'devnet' ? <DeskButton disabled={busy || !desk.account} label="Create one demo dust account" onPress={() => void demo()} tone="ghost" /> : null}
      {rows.map((row) => (
        <View key={row.address} className="gap-1 rounded-2xl bg-[#131C2E] px-4 py-3">
          <Text className="text-base font-bold text-[#EEF2FA]">{KIND_LABEL[row.kind]} · {row.program === 'token-2022' ? 'Token-2022' : 'SPL'}</Text>
          <Text className="text-sm leading-5 text-[#8D9BB5]">{row.reason} Rent about {row.rentSol.toFixed(4)} SOL.</Text>
          {row.kind === 'skip' ? null : (
            <DeskButton label={picked[row.address] ? 'Selected' : 'Select'} onPress={() => setPicked((current) => ({ ...current, [row.address]: !current[row.address] }))} tone="onDark" />
          )}
        </View>
      ))}
      {needsConfirm ? (
        <DeskButton label={confirmValue ? 'Confirmed: burn accounts above the dust line' : 'Tap to confirm burning value'} onPress={() => setConfirmValue((value) => !value)} tone="ghost" />
      ) : null}
      {rows.length ? (
        <>
          <Text className="text-sm text-[#EEF2FA]">You get back about {rent.toFixed(4)} SOL of rent.</Text>
          <DeskButton disabled={busy || !selected.length} label="Burn and close selected" onPress={() => void closeSelected()} />
        </>
      ) : null}
      {note ? <Text className="text-sm leading-5 text-[#EEF2FA]">{note}</Text> : null}
      <Attribution />
    </ShellUiPage>
  )
}
