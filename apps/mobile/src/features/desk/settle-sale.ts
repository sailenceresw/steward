import { swapVerdict, type SwapStatus, type SwapVerdict } from '@steward-pocket/desk'
import type { Signature } from '@solana/kit'
import type { SolanaClient } from '@/features/cluster/data-access/create-solana-client'
import { ApiError, recordTranche } from '@/features/desk/api'
import { dropSignedSale, pushHistory, saveSignedSale, type SignedSale } from '@/features/desk/local-store'

type Rpc = SolanaClient['rpc']

const POLL_MS = 2_500
/** How long a screen waits for the network before it says the swap is not confirmed yet. */
const CONFIRM_WAIT_MS = 60_000
/** The server may be asleep or the phone may have changed network on the way back from the wallet. */
const RECORD_DELAYS_MS = [0, 2_000, 6_000]

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Asks the network about a signed swap until it is settled or the wait is over. A failed read is not an answer. */
export async function awaitSwap(rpc: Rpc, signature: string, signedAt: string, waitMs = CONFIRM_WAIT_MS): Promise<SwapVerdict> {
  const until = Date.now() + waitMs
  for (;;) {
    try {
      const { value } = await rpc.getSignatureStatuses([signature as Signature], { searchTransactionHistory: true }).send()
      const verdict = swapVerdict((value[0] ?? null) as SwapStatus, Date.now() - Date.parse(signedAt))
      if (verdict !== 'waiting') return verdict
    } catch {
      // The network did not answer. Ask again until the wait is over.
    }
    if (Date.now() + POLL_MS > until) return 'waiting'
    await pause(POLL_MS)
  }
}

export type Settled =
  | { state: 'recorded'; saved: Awaited<ReturnType<typeof recordTranche>> }
  /** The chain rejected the swap or never took it. Nothing was sold and it can be signed again. */
  | { state: 'unsold'; verdict: 'failed' | 'dropped' }
  /** Signed, but not confirmed or not recorded yet. The sale stays saved on this phone. */
  | { state: 'unconfirmed' }
  | { state: 'unrecorded' }
  /** The server no longer has this exit. History on this phone keeps the sale. */
  | { state: 'lost' }

/**
 * Finishes a sale the wallet has signed: checks that a real swap landed, writes it to History, and records
 * it on the server. Safe to call again for the same sale.
 */
export async function settleSale(sale: SignedSale, { apiUrl, cluster, rpc }: { apiUrl: string; cluster: 'devnet' | 'mainnet'; rpc: Rpc }): Promise<Settled> {
  if (!sale.landed) {
    // A mainnet swap is unknown on devnet, and that would look like one that never landed.
    if (cluster !== 'mainnet') return { state: 'unconfirmed' }
    const verdict = await awaitSwap(rpc, sale.entry.signature, sale.entry.at)
    if (verdict === 'waiting') return { state: 'unconfirmed' }
    if (verdict !== 'landed') {
      dropSignedSale(sale.entry.signature)
      return { state: 'unsold', verdict }
    }
    saveSignedSale({ ...sale, landed: true })
  }
  pushHistory(sale.entry)
  for (const delay of RECORD_DELAYS_MS) {
    if (delay) await pause(delay)
    try {
      const saved = await recordTranche(apiUrl, sale.runId, sale.index, sale.entry.signature)
      dropSignedSale(sale.entry.signature)
      return { state: 'recorded', saved }
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        dropSignedSale(sale.entry.signature)
        return { state: 'lost' }
      }
    }
  }
  return { state: 'unrecorded' }
}
