import type { Address } from '@solana/kit'
import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Text, View } from 'react-native'
import { requestDevnetDrip } from '@/features/desk/api'
import { airdropDevnetSol } from '@/features/desk/sign-tranche'
import { DeskButton } from '@/features/desk/ui'
import { useDesk } from '@/features/desk/use-desk'
import { useGetBalance } from '@/features/wallet/data-access/use-get-balance'
import { ellipsify } from '@/features/wallet/util/ellipsify'

/** One signature on Solana costs 5,000 lamports. */
const FEE_LAMPORTS = 5000n

/**
 * Devnet only. Asks for the small amount of devnet SOL that pays the memo fee. It shows when the wallet
 * cannot pay the fee, when the balance could not be read, or when `always` is set.
 */
export function DevnetSol({ address, always }: { address: Address; always: boolean }) {
  const desk = useDesk()
  const queries = useQueryClient()
  const balance = useGetBalance(address)
  const [note, setNote] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const short = balance.data !== undefined && balance.data.value < FEE_LAMPORTS

  async function airdrop() {
    setBusy(true)
    setNote(null)
    // The server's drip comes first: public devnet faucets refused airdrops on 7 Dec 2026.
    // The public endpoints stay as a fallback for a self-hosted server without a drip key.
    let dripError = ''
    try {
      const drip = await requestDevnetDrip(desk.apiUrl, address)
      setNote(
        drip.sent && drip.signature
          ? `0.01 devnet SOL sent. That pays for about 2,000 memos. ${ellipsify(drip.signature, 8)}`
          : (drip.reason ?? 'This wallet can already pay the memo fee.'),
      )
      setBusy(false)
      void queries.invalidateQueries({ queryKey: ['get-balance'] })
      return
    } catch (err) {
      dripError = err instanceof Error ? err.message : 'Devnet drip failed'
    }
    try {
      const signature = await airdropDevnetSol(desk.client, address)
      setNote(`Devnet SOL requested. ${ellipsify(signature, 8)}`)
      void queries.invalidateQueries({ queryKey: ['get-balance'] })
    } catch (err) {
      setNote(`${dripError} ${err instanceof Error ? err.message : 'Airdrop failed'}`.trim())
    } finally {
      setBusy(false)
    }
  }

  if (!short && !always && !balance.isError && !note) return null
  return (
    <View className="gap-3 rounded-2xl bg-[#131C2E] px-4 py-4">
      <Text className="text-sm leading-5 text-[#EEF2FA]">
        {note ??
          (short
            ? 'This wallet has no devnet SOL yet. Signing a paper sale costs a tiny devnet fee, and devnet SOL is free.'
            : 'Signing a paper sale costs a tiny devnet fee. Devnet SOL is free.')}
      </Text>
      <DeskButton disabled={busy} label={busy ? 'Getting devnet SOL…' : 'Get devnet SOL for the fee'} onPress={() => void airdrop()} tone="ghost" />
    </View>
  )
}
